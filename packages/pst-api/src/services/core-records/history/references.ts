import type { HistoryChange, HistorySourceOwner } from "pst-db/sqlite";
import { z } from "zod";
import type { RecordsService } from "../../records/types";
import { historyIdentity } from "./identity";

// RB 9.A.49. This is the entire shared representation. Session and workspace
// snapshots, labels, manager origins and transcripts stay in the private space.
const identifier = z.string().min(1);
export const historyReferenceSchema = z.strictObject({
  type: z.enum(["workspace", "session"]),
  id: identifier,
  device: z.strictObject({ ownerId: identifier, id: identifier, name: identifier }),
});
export const historyReferenceId = (type: string, id: string) => historyIdentity("reference", [type, id]);

export const historyReferenceReader =
  (records: RecordsService) => async (projectId: string, type: string, id: string) => {
    if (type !== "session" && type !== "workspace") return null;
    const row = await records.forOwner({ projectId, ownerId: "core" }).get(historyReferenceId(type, id));
    if (!row) return null;
    const parsed = historyReferenceSchema.safeParse(row.value);
    if (row.kind !== "history-reference" || !parsed.success || parsed.data.type !== type || parsed.data.id !== id)
      throw new Error("Invalid shared history reference");
    return parsed.data;
  };

// A repeat after a failed journal acknowledgment is a point read. A different
// device or account must never replace or delete an existing pointer.
export const historyReferenceWriter =
  (records: RecordsService, deviceId: string, deviceName: string) =>
  async (change: HistoryChange, owner: HistorySourceOwner, signal: AbortSignal) => {
    if (!change.projectId) throw new Error("Missing history reference project");
    const shared = records.forOwner({ projectId: change.projectId, ownerId: "core", signal });
    const kind = "history-reference";
    const id = historyReferenceId(change.kind, change.id);
    const page = await shared.query({ kind, where: { id }, limit: 1 });
    const row = page.rows[0];
    if (row) {
      const existing = historyReferenceSchema.parse(row.value);
      if (
        existing.type !== change.kind ||
        existing.id !== change.id ||
        existing.device.id !== deviceId ||
        existing.device.ownerId !== owner.accountId
      )
        throw new Error("History reference belongs to another device or account");
      if (!change.deleted) return;
    } else if (change.deleted) return;
    const pointer = historyReferenceSchema.parse({
      type: change.kind,
      id: change.id,
      device: { ownerId: owner.accountId, id: deviceId, name: deviceName },
    });
    signal.throwIfAborted();
    const outcome = await shared.commit({
      conditional: true,
      observed: page.at,
      operationId: crypto.randomUUID(),
      edits: [change.deleted ? { id, kind, delete: true } : { id, kind, replace: pointer }],
    });
    if (outcome.state === "refused") throw new Error("Shared history reference was refused");
  };
