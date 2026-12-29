import { attachDatabaseAuthority } from "../../db/database-authority";
import type { DbClient } from "../../db/legacy-client";
import { attachDocumentCollector, documentFilesFor } from "../../services/extension-storage/document-files";
import {
  attachIndexNodeFiles,
  createIndexNodeFiles,
  createMemoryIndexNodeFiles,
} from "../../services/extension-storage/index-node-files";
import { recoveryFilesFor } from "../../services/extension-storage/recovery-files";
import { pruneDocumentFiles } from "../services/extension-storage/document-file-retention";
import { collectUnreferencedFiles } from "./collect-unreferenced-files";
export function attachFiles(db: DbClient, path: string, indexNodesPath?: string) {
  attachDatabaseAuthority(db, path);
  recoveryFilesFor(db, path);
  documentFilesFor(db, path);
  const indexNodes =
    path === ":memory:" ? createMemoryIndexNodeFiles() : createIndexNodeFiles(indexNodesPath ?? `${path}-index-nodes`);
  attachIndexNodeFiles(db, indexNodes);
  return {
    indexNodes,
    startCollector: () => attachDocumentCollector(db, (projectId, ids) => pruneDocumentFiles(db, projectId, ids)),
  };
}

export function idleCollection(db: DbClient, indexNodes: Parameters<typeof collectUnreferencedFiles>[1]) {
  let cleanupFiles = collectUnreferencedFiles(db, indexNodes);
  const collectWhileIdle = async (stopped: () => boolean) => {
    while (!stopped()) {
      try {
        if ((await cleanupFiles.next()).done) return;
      } catch (error) {
        cleanupFiles = collectUnreferencedFiles(db, indexNodes);
        throw error;
      }
      await Bun.sleep(0);
    }
  };

  return {
    run: collectWhileIdle,
    close: async () => {
      await cleanupFiles.return();
    },
  };
}
