import type { StorageOwner } from "pstdio-sync";
import { documentFileRootFor } from "./document-file-context";
import type { OrderedReturnSummary } from "./ordered-return-review";

type Summary = OrderedReturnSummary & { ownerId: number; total: number };
type Projects = Map<string, Map<string, Summary>>;
// All handles and savepoints on one engine share its file authority and pending writes.
const databases = new WeakMap<object, Projects>();

// Invalidate inside the serialized writer transaction. A rollback costs one extra
// read. No pending version or payload needs to be scanned on an unchanged read.
export const forgetPendingSummary = (tx: object, owner: StorageOwner) => {
  const projects = databases.get(documentFileRootFor(tx));
  const entries = projects?.get(owner.workbenchId);
  entries?.delete(owner.extensionId);
  if (!entries?.size) projects?.delete(owner.workbenchId);
};

// Keep only active return owners. Bound projects that disappear without a final
// status read by evicting the least recently read project after 32 projects.
export const projectSummaries = (db: object, projectId: string, active: Set<string>) => {
  const root = documentFileRootFor(db);
  const projects = databases.get(root) ?? new Map<string, Map<string, Summary>>();
  databases.set(root, projects);
  const entries = projects.get(projectId) ?? new Map<string, Summary>();
  projects.delete(projectId);
  for (const id of entries.keys()) if (!active.has(id)) entries.delete(id);
  if (active.size) projects.set(projectId, entries);
  if (projects.size > 32) {
    const oldest = projects.keys().next().value!;
    // An in-flight status may still hold the map between owner transactions.
    projects.get(oldest)!.clear();
    projects.delete(oldest);
  }
  return entries;
};
