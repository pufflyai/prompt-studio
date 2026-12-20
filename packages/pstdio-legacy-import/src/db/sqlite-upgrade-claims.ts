import type { Transaction } from "@electric-sql/pglite";
import type * as Y from "yjs";
import { loadFileDocument } from "../services/extension-storage/document-file-persistence";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import type { documents } from "./schemas/documents";
import type { LegacyRecordOwner } from "./sqlite-upgrade-records";

export const claimOwner = "pstdio.local-history-owners";
type Claim = {
  projectId: string;
  kind: "session" | "workspace";
  id: string;
  owner: { managerOrigin: string; accountId: string };
};
const identity = (encoded: unknown) => {
  if (typeof encoded === "string") {
    const pair = JSON.parse(encoded);
    if (
      Array.isArray(pair) &&
      pair.length === 2 &&
      pair.every((value) => typeof value === "string" && value.length) &&
      JSON.stringify(pair) === encoded
    )
      return { managerOrigin: pair[0] as string, accountId: pair[1] as string };
  }
  throw new Error("Invalid legacy history owner");
};

function* claimPages(document: Y.Doc, projectId: string) {
  let page: Claim[] = [];
  for (const kind of ["session", "workspace"] as const) {
    for (const [id, value] of document.getMap(`${kind}s`)) {
      if (!id) throw new Error("Invalid legacy history source");
      page.push({ projectId, kind, id, owner: identity(value) });
      if (page.length === 1000) {
        yield page;
        page = [];
      }
    }
  }
  if (page.length) yield page;
}

// This document is local to the device and can contain claims for different
// accounts. Never infer one from the signed-in user or omit a retired entity.
export async function* legacyHistoryClaims(
  tx: Transaction,
  files: ReturnType<typeof documentFilesFor>,
  owners: LegacyRecordOwner[],
) {
  for (const owner of owners) {
    if (owner.extensionId !== claimOwner) continue;
    if (owner.joined || owner.skipped || owner.after || owner.count !== 1 + owner.documents || owner.documents > 1)
      throw new Error("Unexpected legacy history ownership data");
    if (!owner.documents) continue;
    const { rows } = await tx.query<typeof documents.$inferSelect>(
      "SELECT * FROM documents WHERE owner_id=$1 AND kind='local' AND key='records'",
      [owner.id],
    );
    if (rows.length !== 1) throw new Error("Missing legacy history ownership document");
    const { document } = await loadFileDocument(files, owner.projectId, rows[0]!);
    try {
      if (
        document.store.pendingStructs ||
        document.store.pendingDs ||
        [...document.share.keys()].some((key) => key !== "sessions" && key !== "workspaces")
      )
        throw new Error("Incomplete legacy history ownership data");
      yield* claimPages(document, owner.projectId);
    } finally {
      document.destroy();
    }
  }
}
