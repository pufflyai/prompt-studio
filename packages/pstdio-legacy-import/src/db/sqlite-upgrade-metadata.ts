import type { Transaction } from "@electric-sql/pglite";
import type { JsonObject } from "pst-api-contracts/extension-kernel";
import { coreOwnerId, projectInfoDocumentId, readProjectInfo } from "pst-sync/records";
import * as Y from "yjs";
import { loadFileDocument } from "../services/extension-storage/document-file-persistence";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import type { documents } from "./schemas/documents";
import { claimOwner } from "./sqlite-upgrade-claims";

type Files = ReturnType<typeof documentFilesFor>;
// Only a digest of the complete committed Yjs history can corroborate a live
// cursor. A folded snapshot alone would miss updates made since the last fold.
export const checkpointState = async (
  tx: Transaction,
  files: Files,
  projectId: string,
  extensionId: string,
  key: string,
) => {
  const { rows } = await tx.query<typeof documents.$inferSelect>(
    "SELECT d.* FROM documents d JOIN owners o ON o.id=d.owner_id WHERE o.project_id=$1 AND o.extension_id=$2 AND d.key=$3",
    [projectId, extensionId, key],
  );
  const row = rows[0];
  if (!row) return;
  if (rows.length !== 1 || row.room_of !== null || row.target !== null)
    throw new Error("Ambiguous document checkpoint");
  const { document } = await loadFileDocument(files, projectId, row);
  try {
    if (document.store.pendingStructs || document.store.pendingDs) throw new Error("Incomplete document checkpoint");
    return Y.encodeStateAsUpdate(document);
  } finally {
    document.destroy();
  }
};

const readVersion = async (files: Files, projectId: string, row: typeof documents.$inferSelect) => {
  const { document } = await loadFileDocument(files, projectId, row);
  try {
    if (document.store.pendingStructs || document.store.pendingDs)
      throw new Error("Incomplete extension migration history");
    const scope = JSON.stringify(["project", projectId]);
    let version = 0;
    for (const [key, done] of document.getMap("data-migrations")) {
      const value = JSON.parse(key);
      if (
        !Array.isArray(value) ||
        value.length !== 2 ||
        typeof value[0] !== "string" ||
        !Number.isSafeInteger(value[1]) ||
        value[1] < 0 ||
        done !== true
      )
        throw new Error("Invalid extension migration history");
      if (value[0] === scope) version = Math.max(version, value[1]);
    }
    return version;
  } finally {
    document.destroy();
  }
};

export const legacyVersions = async (tx: Transaction, files: Files, projectId: string) => {
  const { rows } = await tx.query<typeof documents.$inferSelect>(
    `
    SELECT d.* FROM documents d JOIN owners o ON o.id=d.owner_id
    WHERE o.project_id=$1 AND d.key='records' AND o.extension_id<>$2 ORDER BY d.owner_id`,
    [projectId, claimOwner],
  );
  const versions = [];
  for (const row of rows) {
    if (row.kind !== "local") throw new Error("Unexpected extension migration document");
    const version = await readVersion(files, projectId, row);
    if (version) versions.push({ ownerId: row.owner_id, version });
  }
  return versions;
};

const validateProjectInfo = (document: Parameters<typeof readProjectInfo>[0]) => {
  const allowed = new Set(["name", "gitRemote", "composition", "data-owner-inventory"]);
  for (const key of document.share.keys()) {
    if (key !== "project" && key !== "data-owners") throw new Error("Unconverted project information channel");
  }
  for (const [key, value] of document.getMap("project")) {
    if (!allowed.has(key) || typeof value !== "string" || (key === "data-owner-inventory" && value !== "1"))
      throw new Error("Unconverted project information field");
  }
  for (const [id, present] of document.getMap("data-owners")) {
    if (!id || present !== true) throw new Error("Invalid project information owner");
  }
};

export const legacyProjectInfo = async (tx: Transaction, files: Files, projectId: string) => {
  const {
    rows: [row],
  } = await tx.query<typeof documents.$inferSelect>(
    `
    SELECT d.* FROM documents d JOIN owners o ON o.id=d.owner_id
    WHERE o.project_id=$1 AND o.extension_id=$2 AND d.key=$3`,
    [projectId, coreOwnerId, projectInfoDocumentId],
  );
  if (!row) return;
  if (row.kind !== "shared" || row.target !== null || row.room_of !== null)
    throw new Error("Unexpected project information document");
  const { document } = await loadFileDocument(files, projectId, row);
  try {
    if (document.store.pendingStructs || document.store.pendingDs)
      throw new Error("Incomplete project information history");
    validateProjectInfo(document);
    const info = readProjectInfo(document);
    const value: JsonObject = {};
    for (const key of ["name", "gitRemote", "composition"] as const) {
      const field = info[key];
      if (field === undefined) continue;
      if (typeof field !== "string") throw new Error("Invalid shared project information");
      value[key] = field;
    }
    if (info.dataOwners) value.dataOwners = info.dataOwners;
    if (info.dataOwnerInventoryComplete) value.dataOwnerInventoryComplete = true;
    return value;
  } finally {
    document.destroy();
  }
};

export const sharedHistoryKey = "pstdio.history-references";
export const legacyHistoryReferences = async (tx: Transaction, files: Files, projectId: string) => {
  const { rows } = await tx.query<typeof documents.$inferSelect & { extension_id: string }>(
    `SELECT d.*, o.extension_id FROM documents d JOIN owners o ON o.id=d.owner_id
    WHERE o.project_id=$1 AND d.key=$2`,
    [projectId, sharedHistoryKey],
  );
  const row = rows[0];
  if (!row) return;
  if (
    rows.length !== 1 ||
    row.extension_id !== sharedHistoryKey ||
    row.kind !== "shared" ||
    row.room_of !== null ||
    row.target !== null
  )
    throw new Error("Invalid history reference document");
  return {
    digest: row.state_sha256,
    async *pages() {
      const { document } = await loadFileDocument(files, projectId, row);
      try {
        if (
          document.store.pendingStructs ||
          document.store.pendingDs ||
          [...document.share.keys()].some((key) => key !== "references")
        )
          throw new Error("Incomplete history reference document");
        const entries = document.getMap<string>("references");
        let page: Array<{ key: string; value: string }> = [];
        for (const [key, value] of entries) {
          if (typeof value !== "string") throw new Error("Invalid history reference encoding");
          page.push({ key, value });
          if (page.length === 1000) {
            yield page;
            page = [];
          }
        }
        if (page.length) yield page;
      } finally {
        document.destroy();
      }
    },
  };
};
