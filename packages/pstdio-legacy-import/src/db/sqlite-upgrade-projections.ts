import type { Transaction } from "@electric-sql/pglite";
import { artifactFileProjectionSchema } from "pst-api-contracts";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import { nativeDocumentId } from "../services/extension-storage/document-kind";
import { type OrderedFieldMarker, orderedFieldMarkerId } from "../services/extension-storage/ordered-native-metadata";
import type { file_projections } from "./schemas/file-projections";
import { readMarker } from "./sqlite-upgrade-documents";

type Files = ReturnType<typeof documentFilesFor>;
type Projection = typeof file_projections.$inferSelect & { key: string; kind: string };
const copy = async (files: Files, projectId: string, id: number, sha256: string | null, size: number | null) => {
  if (sha256 === null && size === null) return null;
  const bytes = Number(size);
  if (!sha256 || size === null || !Number.isSafeInteger(bytes) || bytes < 1)
    throw new Error("Incomplete legacy projection copy");
  return files.read(projectId, id, "copy", { sha256, bytes });
};
const projection = async (tx: Transaction, files: Files, projectId: string, row: Projection) => {
  if (row.document_id === null) {
    const root = JSON.parse(row.root);
    if (
      !Array.isArray(root) ||
      root.length !== 2 ||
      root[0] !== "artifact" ||
      typeof root[1] !== "string" ||
      !/^[0-9a-f]{64}$/.test(root[1]) ||
      Number(row.completed_revision) !== 0 ||
      row.baseline_sha256 !== null ||
      row.baseline_bytes !== null ||
      row.pending_sha256 !== null ||
      row.pending_bytes !== null ||
      (row.path === "") !== (row.state === null)
    )
      throw new Error("Unresolved legacy artifact projection");
    const state = row.state && artifactFileProjectionSchema.parse({ [row.path]: row.state })[row.path];
    return { type: "artifact" as const, ownerId: row.owner_id, root: root[1], path: row.path, state };
  }
  const id = Number(row.document_id);
  const revision = Number(row.completed_revision);
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    row.state !== null ||
    !["shared", "local"].includes(row.kind) ||
    nativeDocumentId(row.path) !== row.key
  )
    throw new Error("Unresolved legacy file projection");
  const root = JSON.parse(row.root);
  if (
    !Array.isArray(root) ||
    root[0] !== "native" ||
    typeof root[1] !== "string" ||
    root.length !== 2 ||
    root[1] === "handler"
  )
    throw new Error("Unresolved legacy projection binding");
  const marker = await readMarker<OrderedFieldMarker>(
    tx,
    files,
    projectId,
    row.owner_id,
    orderedFieldMarkerId(row.path),
  );
  return {
    type: "text" as const,
    ownerId: row.owner_id,
    copy: root[1],
    revision,
    itemId: marker ? marker.recordId : `document:${row.path}`,
    textPath: marker ? marker.field : "/text",
    generation: marker?.generation,
    baseline: await copy(files, projectId, id, row.baseline_sha256, row.baseline_bytes),
    pending: await copy(files, projectId, id, row.pending_sha256, row.pending_bytes),
  };
};

export async function* legacyProjections(tx: Transaction, files: Files, projectId: string) {
  await tx.query(
    `DECLARE legacy_projections NO SCROLL CURSOR FOR
 SELECT p.*,d.key,d.kind FROM file_projections p JOIN owners o ON o.id=p.owner_id
 LEFT JOIN documents d ON d.id=p.document_id AND d.owner_id=p.owner_id
 WHERE o.project_id=$1 ORDER BY p.owner_id,p.root,p.path`,
    [projectId],
  );
  for (;;) {
    const { rows } = await tx.query<Projection>("FETCH FORWARD 1000 FROM legacy_projections");
    for (const row of rows) yield await projection(tx, files, projectId, row);
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_projections");
}
