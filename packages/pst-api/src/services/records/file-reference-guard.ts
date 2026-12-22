import { readdirSync } from "node:fs";
import { join } from "node:path";
import { storedReferenceExists } from "pstdio-records";
import type { SpaceHandle } from "./service";
import type { RecordsSpace } from "./types";

export interface OpenRecordsSpace {
  projectId: string;
  space?: RecordsSpace;
  promise: Promise<SpaceHandle>;
  path?: string;
  handle?: SpaceHandle;
}
export const createFileReferenceGuard = (input: { home: string; spaces: () => Iterable<OpenRecordsSpace> }) => {
  return async <T>(projectId: string, fileId: string, run: (used: boolean) => T) => {
    const opening = [...input.spaces()].filter((entry) => entry.projectId === projectId);
    await Promise.all(opening.map(async (entry) => (await entry.promise).store.durable()));
    // Re-read the owned connections after awaiting: they also expose pending uncommitted groups.
    const owned = [...input.spaces()].filter((entry) => entry.projectId === projectId && entry.handle);
    const paths = new Set(owned.map((entry) => entry.path));
    const id = `file:${fileId}`;
    let used = owned.some(
      (entry) => entry.handle!.store.hasReference(id, "in") || entry.handle!.store.hasReference(id, "out"),
    );
    const directory = join(input.home, "records", projectId);
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isFile() || !/^(?:project|local-unclaimed|private-[a-f0-9]{64})\.db$/.test(entry.name)) continue;
      const path = join(directory, entry.name);
      if (!paths.has(path) && storedReferenceExists(path, id)) used = true;
    }
    // No await separates the final indexed checks from the caller's final local SQL transaction.
    const result = run(used);
    if (result instanceof Promise) throw new Error("File reference callback must be synchronous");
    return result;
  };
};
