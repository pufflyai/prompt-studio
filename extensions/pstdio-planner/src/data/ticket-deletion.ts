import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { CommandContext, RecordView } from "@pstdio/sdk/extensions";
import { isLegacyTicketAddress } from "./ticket-record-address";

const kind = "ticket-cleanup";
const address = ({ storage }: CommandContext, id: string) =>
  projectCollectionItemId(storage.records.projectId, kind, id);

// A deleted ticket disappears from core number lookup. Save the reference used for this
// deletion with its tombstone, so a failed local cleanup can be retried by the same name.
export const cleanupEdit = (ctx: CommandContext, ticketId: string, reference: string, recordId: string) => ({
  kind,
  id: address(ctx, ticketId),
  replace: { ticketId, reference: reference === ticketId ? null : reference.trim().toUpperCase(), recordId },
});

const marker = (ctx: CommandContext, record?: RecordView) => {
  const ticketId = record?.value.ticketId,
    recordId = record?.value.recordId;
  if (
    !record ||
    record.kind !== kind ||
    typeof ticketId !== "string" ||
    record.id !== address(ctx, ticketId) ||
    typeof recordId !== "string"
  )
    return;
  return {
    ticketId,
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
    return { ticketId, record, legacyRecordId };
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
