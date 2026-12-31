import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { Decision } from "./decisions";
import { type Book, stableRef } from "./model";
import { type Amendment, listRecords, readRecord, saveRecord } from "./records";

const serial = (ref: string) => Number(/^D-(\d+)$/.exec(stableRef(ref))?.[1] ?? 0);
export const nextId = (items: Decision[], floor = 0) => {
  const next = items.reduce((max, row) => Math.max(max, serial(row.id)), floor) + 1;
  if (!Number.isSafeInteger(next)) {
    throw new Error("Cannot allocate a decision number.");
  }
  return `D-${String(next).padStart(3, "0")}`;
};

// Drafts and workspace captures share a sequence. The revision prevents two writers claiming the same number.
export async function allocateId(storage: ExtensionStorageApi, book: Book) {
  const { record, value } = await readRecord<{ id: string; last: number }>(storage, "sequence", "decisions");
  const decisions = await listRecords<Decision>(storage, "decision");
  const pending = await listRecords<Amendment>(storage, "amendment");
  let floor = value?.last ?? 0;
  for (const ref of [...book.rules.map((rule) => rule.ref), ...book.retired]) {
    floor = Math.max(floor, serial(ref));
  }

  for (const amendment of pending) {
    for (const operation of amendment.operations) {
      if (operation.after) {
        floor = Math.max(floor, serial(operation.after.ref));
      }
    }
  }

  const id = nextId(decisions, floor);
  await saveRecord(storage, "sequence", { id: "decisions", last: serial(id) }, record.revision);
  return id;
}

export function checkUniqueIds(items: Decision[], refs: string[]) {
  const used = new Set(items.map((item) => item.id));
  for (const ref of refs) {
    if (used.has(ref)) {
      throw new Error(`${ref} is already a workspace decision. Choose a different ID for the repository rule.`);
    }
  }
}

export async function checkWorkspaceIds(storage: ExtensionStorageApi, refs: string[], workspaceId?: string) {
  if (!refs.length) {
    return;
  }

  const decisions = await listRecords<Decision>(storage, "decision");
  checkUniqueIds(decisions.filter((row) => !workspaceId || row.workspaceId === workspaceId), refs);
}
