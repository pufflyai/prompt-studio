import type { ExtensionStorageApi, ResourceIdentity } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { ticketsCollection as collection, putTicket as put } from "./collections";
import { plannerStorage } from "./planner-storage.fixture";
import { ticketAnchors } from "./ticket-anchors.fixture";
import { withTicketIdentities } from "./ticket-identity";
import { ticketOrderPage } from "./ticket-order-model";
import { ticketRecords, ticketValue } from "./ticket-records";
import type { Ticket } from "./types";

const seeded = new WeakMap<ExtensionStorageApi, Map<string, ResourceIdentity>>();
const identitiesFor = (storage: ExtensionStorageApi) => {
  let identities = seeded.get(storage);
  if (!identities) {
    identities = new Map();
    seeded.set(storage, identities);
  }
  return identities;
};

// Existing behavior fixtures use readable IDs and numbers. Keep their core identities
// separate from Planner records, as the host does for allocated tickets.
export const seedTicketIdentity = (
  storage: ExtensionStorageApi,
  ticket: Pick<Ticket, "id" | "shorthand" | "aliases">,
) => {
  identitiesFor(storage).set(ticket.id, {
    id: ticket.id,
    kind: "ticket",
    shorthand: ticket.shorthand.trim(),
    aliases: ticket.aliases ?? [],
  });
};

export const ticketContext = (storage: ExtensionStorageApi, prefix = "T") => {
  const ctx = makeCommandContext({
    storage,
    params: {},
    projectId: storage.records.projectId,
    overrides: { extensionId: "planner" },
  });
  const core = ctx.resources;
  const allocateMany: typeof core.allocateMany = async ({ kind, records, operationId }) => {
    const identities = identitiesFor(storage);
    const start = [...identities.values()].filter((item) => item.kind === kind).length;
    const edits = records.map(({ id, idPrefix, record }) => ({
      id: id ?? storage.records.ids.create(idPrefix),
      kind: record.kind,
      replace: record.value,
    }));
    const saved = await storage.records.commit({ operationId, conditional: true, edits });
    if (saved.state === "refused") throw new Error("Allocation refused");
    return edits.map(({ id }, index) => {
      const identity = {
        kind,
        id,
        aliases: [],
        shorthand: `${kind === "ticket" ? prefix : "RP"}-${start + index + 1}`,
      };
      identities.set(id, identity);
      return identity;
    });
  };
  ctx.resources = {
    ...core,
    ...ticketAnchors(storage),
    allocateMany,
    allocate: async ({ kind, operationId, ...record }) =>
      (await allocateMany({ kind, operationId, records: [record] }))[0]!,
    removed: async () => {},
    identity: async (input) => identitiesFor(storage).get(input.id) ?? core.identity(input),
    identityMany: async ({ kind, ids }) => {
      const values = await core.identityMany({ kind, ids });
      return ids.map((id, index) => identitiesFor(storage).get(id) ?? values[index] ?? null);
    },
    findByShorthand: async (input) => [
      ...[...identitiesFor(storage).values()].filter(
        (identity) => identity.shorthand === input.shorthand || identity.aliases.includes(input.shorthand),
      ),
      ...(await core.findByShorthand(input)).filter(({ id }) => !identitiesFor(storage).has(id)),
    ],
  };

  return { storage, resources: ctx.resources };
};

export const putTicket = async (storage: ExtensionStorageApi, ticket: Ticket) => {
  seedTicketIdentity(storage, ticket);
  return put(ticketContext(storage), ticket);
};
export const ticketsCollection = (storage: ExtensionStorageApi) => {
  const ctx = ticketContext(storage);
  const records = collection(ctx);
  return {
    ...records,
    list: async () => {
      const tickets = [];
      const seen = new Set<string>();
      for (let offset = 0; ; offset += 100) {
        const { rows } = await ticketOrderPage(storage, "ordered", offset);
        for (const { fields } of rows) {
          const id = String(fields.logical);
          if (seen.has(id)) continue;
          seen.add(id);
          const row = await ticketRecords(storage).get(id);
          if (row) tickets.push(row);
        }
        if (rows.length < 100) break;
      }
      return withTicketIdentities(ctx, tickets);
    },
    put: async (id: string, ticket: Ticket) => {
      seedTicketIdentity(storage, ticket);
      await records.put(id, ticket);
    },
    update: async (id: string, ticket: Ticket) => {
      seedTicketIdentity(storage, ticket);
      await records.update(id, ticket);
    },
    createIfAbsent: async (id: string, ticket: Ticket) => {
      if (await records.get(id)) return false;
      seedTicketIdentity(storage, ticket);
      await records.put(id, ticket);
      return true;
    },
  };
};

// Bulk fixtures enter at the current storage version and keep core numbers separate.
export const createTicketRecordStorage = async (tickets: Ticket[]) => {
  const storage = plannerStorage();
  const { records } = storage;
  await records.migrate(5, async () => {});
  for (let offset = 0; offset < tickets.length; offset += 100) {
    const edits = tickets.slice(offset, offset + 100).map((ticket) => {
      seedTicketIdentity(storage, ticket);
      return { kind: "ticket", id: ticket.id, replace: ticketValue(ticket) };
    });
    const result = await records.commit({ operationId: records.ids.create(), edits });
    if (result.state === "refused") throw new Error("Could not seed ticket records");
  }
  return storage;
};
