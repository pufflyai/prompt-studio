import { isDeepStrictEqual } from "node:util";
import type { openRecordStore } from "pst-db/test-fixtures";
import { type GroupCommit, storageRecordId } from "pst-sync/records";
import { statusAddress } from "./metadata.fixture";

export function isTicketProbe(id: string) {
  const [type, scope, area, name, key, ...rest] = JSON.parse(id);
  return (
    type === "project" &&
    scope === "p" &&
    name === "tickets" &&
    !rest.length &&
    ((area === "collection" && typeof key === "string" && key) || (area === "collection-moved" && key === undefined))
  );
}

function isTicket(id: string) {
  try {
    const key = JSON.parse(id)[3];
    return (
      typeof key === "string" &&
      key.startsWith("ticket:") &&
      key.length > 7 &&
      storageRecordId(["project", "p", "kv"], key) === id
    );
  } catch {
    return false;
  }
}

export const supportedMove = (group: GroupCommit) => {
  for (const edit of group.edits) {
    if (
      edit.replace &&
      typeof edit.replace === "object" &&
      !Array.isArray(edit.replace) &&
      isTicket(edit.recordId) &&
      Object.keys(edit).every((key) => ["recordId", "replace", "expectedRevision"].includes(key)) &&
      typeof edit.replace.statusId === "string" &&
      typeof edit.replace.updatedAt === "string" &&
      Number.isFinite(Date.parse(edit.replace.updatedAt)) &&
      new Date(edit.replace.updatedAt).toISOString() === edit.replace.updatedAt
    )
      continue;
    const status = edit.set?.["/statusId"];
    if (
      !isTicket(edit.recordId) ||
      Object.keys(edit).some((key) => !["recordId", "expectedRevision", "set"].includes(key)) ||
      Object.keys(edit.set ?? {}).length !== 1 ||
      typeof status !== "string"
    )
      throw Error("Unsupported fixture edit");
  }
};
// The actual command replaces the whole stored ticket. Compare under
// the owner revision guard so only status and update time may change.
export function validateMove(db: ReturnType<typeof openRecordStore>, request: GroupCommit) {
  for (const edit of request.edits) {
    let status = edit.set?.["/statusId"];
    if (edit.replace && typeof edit.replace === "object" && !Array.isArray(edit.replace)) {
      const current = db.value(edit.recordId);
      const { statusId, updatedAt } = edit.replace;
      if (
        !current ||
        typeof current !== "object" ||
        !isDeepStrictEqual(edit.replace, { ...current, statusId, updatedAt })
      )
        throw Error("Unsupported fixture edit");
      status = statusId;
    }
    if (!db.value(statusAddress(String(status)))) throw Error("Unsupported fixture edit");
  }
}
