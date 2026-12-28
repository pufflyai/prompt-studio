import { isDeepStrictEqual } from "node:util";
import type { openRecordStore } from "pst-db/test-fixtures";
import { type GroupCommit, storageRecordId } from "pst-sync/records";
import { z } from "zod";
import { blobId, blobMetadata } from "../../services/shared-files/blob-record";
import { statusAddress } from "./metadata.fixture";

export function isTicketProbe(id: string) {
  // A move marker redirects collection reads to the current native key.
  if (isTicket(id)) return true;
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

const ticketFiles = z.object({
  files: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        blobId: z.string().min(1),
        name: z.string(),
        createdAt: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
  updatedAt: z.string(),
});
type Edit = GroupCommit["edits"][number];
// The editor may append a file or change its timestamp. Other fields, including
// the number, status and other file references, must survive unchanged.
export function validateFileEdit(db: ReturnType<typeof openRecordStore>, id: string, parent: Edit, file: Edit) {
  const before = db.value(parent.recordId);
  const current = ticketFiles.parse(before);
  const next = ticketFiles.parse(parent.replace);
  const metadata = blobMetadata.parse(file.replace);
  const target = next.files.find((f) => blobId(f.blobId) === file.recordId);
  if (
    !target ||
    target.name !== metadata.name ||
    target.updatedAt !== next.updatedAt ||
    metadata.scopeType !== "resource" ||
    metadata.scopeId !== id
  )
    throw Error("Unexpected file edit");
  const files = current.files;
  const index = files.findIndex((f) => f.blobId === target.blobId);
  if (db.value(file.recordId)) {
    if (index === -1) throw Error("Unlinked file");
    files[index] = { ...files[index]!, updatedAt: next.updatedAt };
  } else {
    if (files.some((f) => f.id === target.id || f.blobId === target.blobId)) throw Error("Duplicate file");
    files.push(target);
  }
  if (
    Object.keys(parent).some((key) => !["recordId", "expectedRevision", "replace"].includes(key)) ||
    !isDeepStrictEqual(parent.replace, { ...(before as object), files, updatedAt: next.updatedAt })
  )
    throw Error("Unexpected file edit");
}
