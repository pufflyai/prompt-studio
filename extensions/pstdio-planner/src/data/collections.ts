import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { dependencyBlockerRefs, withIndependentBlockers } from "./dependency-blockers";
import { publishTicketChanges } from "./ticket-activity";
import { normalizeTicketDependencies } from "./ticket-dependencies";
import { deleteTicketBlobs, deleteTicketScopedBlobs } from "./ticket-file-content";
import { queueTicketWrite } from "./ticket-write-queue";
import type { StoredStatus, StoredTag, StoredTicket, Ticket } from "./types";

export { TICKETS_COLLECTION } from "./ticket-records";

import { statusesCollection, tagsCollection } from "./definition-query";
import {
  readTicketIdentity,
  type TicketContext,
  ticketWithIdentity,
  withTicketIdentities,
  withTicketIdentity,
} from "./ticket-identity";
import { changeTicketRecord, isDeletedTicket, ticketRecord, ticketRecords, ticketValue } from "./ticket-records";

export { STATUSES_COLLECTION, statusesCollection, TAGS_COLLECTION, tagsCollection } from "./definition-query";

// File bodies and images are blobs, deleted once the ticket stops using them. A write that read
// the ticket before such a change would bring back references to deleted blobs. So only
// changeTicketFiles changes `files` and `attachments`, and every other write runs in the
// ticket's queue and keeps the stored ones.
const withStoredOrder = (stored: StoredTicket, ticket: StoredTicket) => {
  const { sortOrder: _legacy, ...next } = ticket;
  return {
    ...next,
    ...(Object.hasOwn(stored, "sortOrder") ? { sortOrder: stored.sortOrder } : {}),
    position: stored.position ?? ticket.position,
  };
};

const withStoredBlobRefs = (stored: StoredTicket, ticket: StoredTicket) => ({
  ...withStoredOrder(stored, ticket),
  files: stored.files,
  attachments: stored.attachments,
});

export const ticketsCollection = (ctx: TicketContext) => {
  const records = ticketRecords(ctx.storage);
  const changeStored = (id: string, change: (current: StoredTicket) => Promise<StoredTicket>) =>
    queueTicketWrite(id, async () => {
      let before: StoredTicket | undefined;
      const saved = await changeTicketRecord(ctx.storage, id, (current) => {
        before = current;
        return change(current);
      });
      if (saved && before) await publishTicketChanges(ctx, before, saved);
      return saved;
    });
  return {
    get: async (id: string) => {
      const record = await records.get(id);
      return record ? readTicketIdentity(ctx, record) : undefined;
    },
    getMany: async (ids: string[]) => {
      const selected = await Promise.all(ids.map((id) => records.get(id)));
      const tickets = await withTicketIdentities(
        ctx,
        selected.filter((ticket) => ticket !== undefined),
      );
      const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
      return ids.map((id) => byId.get(id));
    },
    put: (id: string, ticket: StoredTicket) =>
      queueTicketWrite(id, async () => {
        if (await records.createIfAbsent(id, ticketRecord(ticket))) return;
        let before: StoredTicket | undefined;
        const saved = await changeTicketRecord(ctx.storage, id, (current) => {
          before = current;
          return withStoredBlobRefs(current, ticket);
        });
        if (saved && before) await publishTicketChanges(ctx, before, saved);
        if (!saved) throw new Error(`Item not found: ${id}`);
      }),
    update: (id: string, ticket: StoredTicket) =>
      queueTicketWrite(id, async () => {
        let before: StoredTicket | undefined;
        const saved = await changeTicketRecord(ctx.storage, id, (current) => {
          before = current;
          return withStoredBlobRefs(current, ticket);
        });
        if (saved && before) await publishTicketChanges(ctx, before, saved);
        if (!saved) throw new Error(`Item not found: ${id}`);
      }),
    change: (id: string, change: (current: Ticket) => Promise<StoredTicket>) =>
      changeStored(id, async (current) => change(await withTicketIdentity(ctx, current))),
    changeStored,
    // The ticket's blobs, file bodies and images alike, have no other owner.
    delete: (id: string, beforeCommit?: (recordId: string) => Promise<void>) =>
      queueTicketWrite(id, async () => {
        await records.delete(id, beforeCommit);
        if (await records.get(id)) throw new Error(`Ticket ${id} is still present after deletion`);
        if (await isDeletedTicket(ctx.storage, id)) await deleteTicketBlobs(ctx.storage, id);
      }),
  };
};

/**
 * The only write that changes a ticket's files and attachments. `change` receives the stored
 * ticket, with its core number, inside the ticket's queue and returns it unchanged to skip the
 * write. After the write, the file bodies and ticket-scoped images the ticket no longer uses are
 * deleted.
 */
export const changeTicketFiles = (ctx: TicketContext, ticketId: string, change: (stored: Ticket) => Promise<Ticket>) =>
  queueTicketWrite(ticketId, async () => {
    const stored = await ticketsCollection(ctx).get(ticketId);
    if (!stored) throw new Error(`Unknown ticket: ${ticketId}`);
    const changed = await change(stored);
    if (changed === stored) return stored;
    const next = await withDerivedTicketState(ctx, changed);
    const saved = await changeTicketRecord(ctx.storage, ticketId, (current) => withStoredOrder(current, next));
    if (!saved) throw new Error(`Item not found: ${ticketId}`);
    const unused = (ids: string[], kept: string[]) => ids.filter((id) => !kept.includes(id));
    const bodies = (ticket: StoredTicket) => (ticket.files ?? []).map((file) => file.blobId);
    const images = (ticket: StoredTicket) => (ticket.attachments ?? []).map((attachment) => attachment.id);
    await deleteTicketScopedBlobs(
      ctx.storage,
      ticketId,
      unused([...bodies(stored), ...images(stored)], [...bodies(next), ...images(next)]),
    );
    return next;
  });

// Number and contents share the same operation. Failed validation consumes neither.
export const allocateTicket = async (ctx: TicketContext, input: Omit<StoredTicket, "id">) => {
  const { records } = ctx.storage;
  const id = records.ids.create();
  const ticket = { ...input, id };
  const identity = await ctx.resources.allocate({
    kind: "ticket",
    id,
    operationId: records.ids.create(),
    record: { kind: "ticket", value: ticketValue(ticket) },
  });
  return ticketWithIdentity(ticket, identity);
};

export const putTicket = async (ctx: TicketContext, ticket: StoredTicket) => {
  const next = await withDerivedTicketState(ctx, await withTicketIdentity(ctx, ticket));
  await ticketsCollection(ctx).put(ticket.id, next);
  return next;
};

export const updateTicket = async (ctx: TicketContext, ticket: StoredTicket) => {
  const next = await withDerivedTicketState(ctx, await withTicketIdentity(ctx, ticket));
  await ticketsCollection(ctx).update(ticket.id, next);
  return next;
};

export const putStatus = async (storage: ExtensionStorageApi, status: StoredStatus) => {
  await statusesCollection(storage).put(status.id, status);
  return status;
};

export const putTag = async (storage: ExtensionStorageApi, tag: StoredTag) => {
  await tagsCollection(storage).put(tag.id, tag);
  return tag;
};

export const withDerivedTicketState = async (ctx: TicketContext, ticket: Ticket) => withIndependentBlocker(ctx, ticket);

const withIndependentBlocker = async (ctx: TicketContext, ticket: Ticket) => {
  if (!dependencyBlockerRefs(ticket.blockedReason)) return ticket;
  const ids = normalizeTicketDependencies(ticket.dependsOn);
  const tickets: Ticket[] = [];
  for (const id of ids) {
    if (id === ticket.id) continue;
    const records = ticketsCollection(ctx);
    const stored =
      (await records.get(id)) ?? (id !== id.toLowerCase() ? await records.get(id.toLowerCase()) : undefined);
    if (stored) tickets.push(stored);
    else {
      const matches = await ctx.resources.findByShorthand({ kind: "ticket", shorthand: id.trim().toUpperCase() });
      for (const match of matches) {
        const dependency = await ticketsCollection(ctx).get(match.id);
        if (dependency) tickets.push(dependency);
      }
    }
  }
  return withIndependentBlockers([...tickets, ticket]).at(-1)!;
};
