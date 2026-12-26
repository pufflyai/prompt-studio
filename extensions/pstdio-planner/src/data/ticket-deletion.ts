import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { CommandContext, ExtensionContextBase, RecordView } from "@pstdio/sdk/extensions";
import { isLegacyTicketAddress, ticketAddresses } from "./ticket-record-address";

const kind = "ticket-cleanup";
type StorageContext = Pick<ExtensionContextBase, "storage">;
const address = ({ storage }: StorageContext, id: string) =>
  projectCollectionItemId(storage.records.projectId, kind, id);

// A deleted ticket disappears from core number lookup. Save the reference used for this
// deletion with its tombstone, so a failed local cleanup can be retried by the same name.
export const cleanupEdit = async (ctx: CommandContext, ticketId: string, reference: string, recordId: string) => ({
  kind,
  id: address(ctx, ticketId),
  replace: {
    ticketId,
    reference: reference === ticketId ? null : reference.trim().toUpperCase(),
    recordId,
    deviceId: (await ctx.workspaces.getDevice()).deviceId,
    intentId: ctx.storage.records.ids.create(),
  },
});

const marker = (ctx: StorageContext, record?: RecordView) => {
  const ticketId = record?.value.ticketId,
    recordId = record?.value.recordId;
  if (
    !record ||
    record.kind !== kind ||
    typeof ticketId !== "string" ||
    !ticketId ||
    record.id !== address(ctx, ticketId) ||
    typeof recordId !== "string" ||
    !ticketAddresses(ctx.storage, ticketId).includes(recordId)
  )
    return;
  return {
    ticketId,
    recordId,
    deviceId: typeof record.value.deviceId === "string" ? record.value.deviceId : undefined,
    intentId: typeof record.value.intentId === "string" ? record.value.intentId : undefined,
    record,
    legacyRecordId: isLegacyTicketAddress(ctx.storage, ticketId, recordId) ? recordId : undefined,
  };
};
export const readCleanup = async (ctx: CommandContext, ticketId: string) => {
  const { records } = ctx.storage;
  const current = marker(ctx, await records.get(address(ctx, ticketId)));
  if (current) return current;
  const record = await records.get(projectRecordId(records.projectId, `legacy-delete-cleanup:${ticketId}`));
  const legacyRecordId = record?.value.value;
  if (
    record?.kind === "setting" &&
    typeof legacyRecordId === "string" &&
    isLegacyTicketAddress(ctx.storage, ticketId, legacyRecordId)
  )
    return { ticketId, record, legacyRecordId, recordId: legacyRecordId, deviceId: undefined, intentId: undefined };
};
export const findCleanup = async (ctx: CommandContext, ref: string) => {
  const direct = await readCleanup(ctx, ref);
  if (direct) return direct;
  const reference = ref.trim().toUpperCase();
  const page = await ctx.storage.records.query({ kind, where: { "/reference": reference }, limit: 2 });
  const matches = new Map(
    page.rows.map((row) => {
      const entry = marker(ctx, row);
      if (!entry) throw new Error("Invalid deletion marker");
      return [entry.ticketId, entry];
    }),
  );
  for (const { id } of await ctx.resources.findByShorthand({ kind: "ticket", shorthand: reference })) {
    const entry = await readCleanup(ctx, id);
    if (entry) matches.set(id, entry);
  }
  if (matches.size > 1) throw new Error(`Several deleted tickets match "${ref}". Use a ticket ID.`);
  return matches.values().next().value;
};
export const clearCleanup = async (ctx: CommandContext, record: RecordView) => {
  const { records } = ctx.storage;
  const result = await records.commit({
    operationId: records.ids.create(),
    conditional: true,
    observed: record.at,
    edits: [{ id: record.id, kind: record.kind, delete: true }],
  });
  if (result.state === "refused") throw new Error("Ticket cleanup changed. Retry the deletion.");
};

export const localCleanupPage = async (ctx: StorageContext, deviceId: string, after?: string) => {
  const page = await ctx.storage.records.query({ kind, where: { "/deviceId": deviceId }, limit: 32, after });
  const jobs = page.rows.flatMap((row) => {
    const current = marker(ctx, row);
    if (!current || current.deviceId !== deviceId || !current.intentId) return [];
    return [{ ticketId: current.ticketId, intentId: current.intentId }];
  });
  return { jobs, next: page.next, hasRows: page.rows.length > 0 };
};
