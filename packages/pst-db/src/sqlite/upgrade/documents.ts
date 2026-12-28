import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { isAbsolute, join, sep } from "node:path";
import type { Transaction } from "@electric-sql/pglite";
import {
  createDocumentFiles,
  type DocumentFileReference,
  documentFilePath,
} from "../../services/extension-storage/document-files";
import type { Roots } from "./files";

type Address = { project: string; id: number };
type Head = Address & { revision: number; folded_revision: number; state_bytes: number; state_sha256: string };
type Copy = Address & {
  baseline_sha256: string | null;
  baseline_bytes: number | null;
  pending_sha256: string | null;
  pending_bytes: number | null;
};
type Kind = Parameters<typeof documentFilePath>[2];

// The descriptor is bounded metadata. Stream snapshots, updates, retry
// identities and file copies, even when a single object is very large.
function verifier(restored: string) {
  if (!isAbsolute(restored)) throw Error("Invalid document root");
  const root = join(restored, "pstdio.db-documents");
  const files = createDocumentFiles(root);
  async function objectPath({ project, id }: Address, kind: Kind, ref: DocumentFileReference) {
    if (!project || typeof ref.sha256 !== "string" || !Number.isSafeInteger(ref.bytes) || ref.bytes < 0)
      throw Error("Invalid document file reference");
    const parts = documentFilePath(project, id, kind, ref.sha256).split(sep);
    let path = root;
    if (!(await lstat(restored)).isDirectory()) throw Error("Invalid document root");
    for (const part of parts) {
      if (!(await lstat(path)).isDirectory()) throw Error("Invalid document file directory");
      path = join(path, part);
    }
    const stat = await lstat(path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== ref.bytes) throw Error("Invalid document file");
    return path;
  }
  async function check(address: Address, kind: Kind, ref: DocumentFileReference) {
    const path = await objectPath(address, kind, ref);
    if (kind === "head") {
      if (ref.bytes > 65536) throw Error("Unsupported document header size");
      return;
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (hash.digest("hex") !== ref.sha256) throw Error("Document file mismatch");
  }
  return {
    async document(row: Head) {
      const ref = { sha256: row.state_sha256, bytes: row.state_bytes };
      await check(row, "head", ref);
      const head = await files.head(row.project, row.id, ref);
      if (head.imported !== undefined && head.imported !== true) throw Error("Invalid document history marker");
      if (head.revision !== row.revision || head.foldedRevision !== row.folded_revision)
        throw Error("Document revision mismatch");
      await check(row, "state", head.snapshot);
      for (const update of head.updates) await check(row, "update", update);
      if (head.operations) await check(row, "operations", head.operations);
    },
    async copies(row: Copy) {
      for (const name of ["baseline", "pending"] as const) {
        const sha256 = row[`${name}_sha256`],
          bytes = row[`${name}_bytes`];
        if (sha256 === null && bytes === null) continue;
        if (sha256 === null || bytes === null) throw Error("Incomplete document copy");
        await check(row, "copy", { sha256, bytes });
      }
    },
  };
}

// No directory or file name is read from the historical workspace path.
export async function verifyDocumentFiles(tx: Transaction, roots?: Roots) {
  const files = roots && verifier(roots.restored);
  await tx.exec(`DECLARE heads NO SCROLL CURSOR FOR
 SELECT o.project_id AS project,d.id,d.revision,d.folded_revision,d.state_bytes,d.state_sha256
 FROM documents d LEFT JOIN owners o ON o.id=d.owner_id`);
  for (;;) {
    const { rows } = await tx.query<Head>("FETCH 64 FROM heads");
    if (!rows.length) break;
    if (!files) throw Error("Missing offline document root");
    for (const row of rows) await files.document(row);
  }
  await tx.exec("CLOSE heads");
  await tx.exec(`DECLARE copies NO SCROLL CURSOR FOR
 SELECT o.project_id AS project,d.id,f.baseline_sha256,f.baseline_bytes,f.pending_sha256,f.pending_bytes
 FROM file_projections f LEFT JOIN owners o ON o.id=f.owner_id
 LEFT JOIN documents d ON d.id=f.document_id AND d.owner_id=f.owner_id
 WHERE f.baseline_sha256 IS NOT NULL OR f.baseline_bytes IS NOT NULL OR f.pending_sha256 IS NOT NULL OR f.pending_bytes IS NOT NULL`);
  for (;;) {
    const { rows } = await tx.query<Copy>("FETCH 64 FROM copies");
    if (!rows.length) break;
    if (!files) throw Error("Missing offline document root");
    for (const row of rows) await files.copies(row);
  }
  await tx.exec("CLOSE copies");
}
