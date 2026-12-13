import { lstatSync, mkdirSync, renameSync, rmdirSync } from "node:fs";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { JsonObject, ResourceRef } from "pstdio-api-contracts/extension-kernel";

export interface WorkspaceAttachmentEntry {
  id: string;
  label: string;
  ownerId: string;
  resource?: ResourceRef;
  cleanupFailed?: boolean;
  cleanup: { kind: "scratch" | "provider-scratch" } | { kind: "command"; commandId: string; params: JsonObject };
}

type Dispose = (attachment: WorkspaceAttachmentEntry) => Promise<void>;

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const alreadyExists = (error: unknown) => (error as NodeJS.ErrnoException).code === "EEXIST";
const component = (id: string) => {
  if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(id)) throw new Error("Invalid workspace or attachment identity.");
  return id;
};

const managedDirectory = async (path: string, create: boolean) => {
  if (create) {
    try {
      await mkdir(path, { mode: 0o700 });
    } catch (error) {
      if (!alreadyExists(error)) throw error;
    }
  }
  try {
    if (!(await lstat(path)).isDirectory())
      throw new Error("Workspace scratch or attachment storage is not a managed directory.");
    return path;
  } catch (error) {
    if (missing(error) && !create) return null;
    throw error;
  }
};

export const createWorkspaceAttachmentStore = (runtimeRoot: string) => {
  const pending = new Map<string, Promise<unknown>>();
  const releasing = new Set<string>();
  const serialize = <T>(workspaceId: string, work: () => Promise<T>) => {
    const prior = pending.get(workspaceId) ?? Promise.resolve();
    const result = prior.catch(() => undefined).then(work);
    pending.set(workspaceId, result);
    return result.finally(() => {
      if (pending.get(workspaceId) === result) pending.delete(workspaceId);
    });
  };
  const assertCanMutate = (workspaceId: string) => {
    if (releasing.has(workspaceId)) throw new Error("Workspace attachment cleanup is in progress.");
  };
  const registry = join(runtimeRoot, "workspace-attachments");
  const ledger = (workspaceId: string) => join(registry, `${component(workspaceId)}.json`);
  const list = async (workspaceId: string): Promise<WorkspaceAttachmentEntry[]> => {
    const path = ledger(workspaceId);
    if (!(await managedDirectory(registry, false))) return [];
    try {
      if (!(await lstat(path)).isFile()) throw new Error("Workspace attachment registry is not a regular file.");
      return JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
  };
  const save = async (workspaceId: string, entries: WorkspaceAttachmentEntry[]) => {
    const path = ledger(workspaceId);
    if (!entries.length) {
      if (await managedDirectory(registry, false)) await rm(path, { force: true });
      return;
    }
    await mkdir(runtimeRoot, { recursive: true, mode: 0o700 });
    await managedDirectory(registry, true);
    const temporary = `${path}.${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(entries), { flag: "wx", mode: 0o600 });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  };
  const remember = async (workspaceId: string, entry: WorkspaceAttachmentEntry) => {
    component(entry.id);
    const entries = await list(workspaceId);
    const existing = entries.find((item) => item.id === entry.id);
    if (existing) {
      if (existing.cleanupFailed) throw new Error("Release this workspace attachment before reusing its identity.");
      const { cleanupFailed: _cleanupFailed, ...registration } = existing;
      if (!isDeepStrictEqual(registration, entry)) throw new Error("Workspace attachment identity is already in use.");
      return;
    }
    await save(workspaceId, [...entries, entry]);
  };
  const scratchRoot = join(runtimeRoot, "scratch");
  const scratchDirectory = (path: string, create: boolean) => {
    if (create) {
      try {
        mkdirSync(path, { mode: 0o700 });
      } catch (error) {
        if (!alreadyExists(error)) throw error;
      }
    }
    const stats = lstatSync(path, { throwIfNoEntry: false });
    if (!stats) return null;
    const owner = process.getuid?.();
    if (!stats.isDirectory() || (owner !== undefined && (stats.uid !== owner || (stats.mode & 0o022) !== 0)))
      throw new Error("Workspace scratch is not a private managed directory.");
    return path;
  };
  const workspaceScratch = (workspaceId: string, create: boolean) =>
    scratchDirectory(scratchRoot, create) && scratchDirectory(join(scratchRoot, component(workspaceId)), create);

  const removeScratch = async (workspaceId: string, id: string) => {
    // Move the leaf without following links. Recursive deletion then runs under
    // the private registry, away from paths a running tool uses for scratch.
    if (!scratchDirectory(registry, false)) throw new Error("Workspace attachment registry is unavailable.");
    const directory = workspaceScratch(workspaceId, false);
    const staged = join(registry, `${component(workspaceId)}.${component(id)}.scratch`);
    if (directory && !lstatSync(staged, { throwIfNoEntry: false })) {
      try {
        renameSync(join(directory, id), staged);
      } catch (error) {
        if (!missing(error)) throw error;
      }
    }
    await rm(staged, { force: true, recursive: true });
  };
  const removeEmptyWorkspaceScratch = (workspaceId: string) => {
    const directory = workspaceScratch(workspaceId, false);
    if (!directory) return;
    try {
      rmdirSync(directory);
    } catch (error) {
      if (!missing(error) && (error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error;
    }
  };
  const remove = async (workspaceId: string, entry: WorkspaceAttachmentEntry, dispose: Dispose) => {
    try {
      if (entry.cleanup.kind !== "scratch") await dispose(entry);
      else await removeScratch(workspaceId, entry.id);
    } catch (error) {
      await save(
        workspaceId,
        (await list(workspaceId)).map((item) => (item.id === entry.id ? { ...item, cleanupFailed: true } : item)),
      );
      throw error;
    }
    await save(
      workspaceId,
      (await list(workspaceId)).filter((item) => item.id !== entry.id),
    );
  };

  const withRelease = async <T>(workspaceId: string, work: () => Promise<T>) => {
    releasing.add(workspaceId);
    try {
      return await work();
    } finally {
      releasing.delete(workspaceId);
    }
  };

  return {
    list,
    async register<Result>(
      workspaceId: string,
      entry: WorkspaceAttachmentEntry,
      start: () => Promise<Result>,
      admit?: () => Promise<unknown>,
    ) {
      assertCanMutate(workspaceId);
      return serialize(workspaceId, async () => {
        await admit?.();
        await remember(workspaceId, entry);
        return start();
      });
    },
    async allocate(
      workspaceId: string,
      entry: WorkspaceAttachmentEntry,
      allocateRemote?: () => Promise<string>,
      admit?: () => Promise<unknown>,
    ) {
      assertCanMutate(workspaceId);
      return serialize(workspaceId, async () => {
        await admit?.();
        if (entry.cleanup.kind === "command") throw new Error("A scratch allocation requires scratch cleanup.");
        await remember(workspaceId, entry);
        if (entry.cleanup.kind === "provider-scratch") {
          if (!allocateRemote) throw new Error("Workspace provider scratch is unavailable.");
          return allocateRemote();
        }
        const directory = workspaceScratch(workspaceId, true);
        const allocated = directory && scratchDirectory(join(directory, component(entry.id)), true);
        if (!allocated) throw new Error("Workspace scratch is unavailable.");
        return allocated;
      });
    },
    async release(workspaceId: string, id: string, ownerId: string, dispose: Dispose) {
      assertCanMutate(workspaceId);
      await serialize(workspaceId, () =>
        withRelease(workspaceId, async () => {
          const entry = (await list(workspaceId)).find((item) => item.id === id);
          if (!entry) return;
          if (entry.ownerId !== ownerId) throw new Error("Workspace attachment belongs to another tool.");
          await remove(workspaceId, entry, dispose);
        }),
      );
    },
    async releaseAll(
      workspaceId: string,
      dispose: Dispose,
      callbacks?: { didChange(): void; complete?: () => Promise<void> },
    ) {
      assertCanMutate(workspaceId);
      await serialize(workspaceId, () =>
        withRelease(workspaceId, async () => {
          const entries = await list(workspaceId);
          try {
            for (const entry of entries.filter((item) => item.cleanup.kind === "command"))
              await remove(workspaceId, entry, dispose);
            for (const entry of entries.filter((item) => item.cleanup.kind !== "command"))
              await remove(workspaceId, entry, dispose);
            removeEmptyWorkspaceScratch(workspaceId);
            await callbacks?.complete?.();
          } finally {
            if (entries.length) callbacks?.didChange();
          }
        }),
      );
    },
  };
};
