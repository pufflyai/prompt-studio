import { createHash } from "node:crypto";
import { lstat, readdir, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { z } from "zod";
import { canonicalWorkspacePath } from "../../features/workspaces/workspace-directory-paths";
import { AccountRequestError } from "./account-errors";
import { readPrivateFile, serializeNativeWrite, writePrivateFile } from "./private-file";

const reference = z.strictObject({
  extensionId: z.string(),
  key: z.string(),
  file: z.string().regex(/^[a-f0-9]{64}$/),
});
const schema = z.strictObject({ sealed: z.boolean(), decisionRequired: z.boolean(), entries: z.array(reference) });
const storedText = z.string().optional();
const readText = (root: string, file: string) => readPrivateFile(join(root, file), storedText, undefined);
const identity = (value: string) => createHash("sha256").update(value).digest("hex");
const ownerRequired = () => new AccountRequestError("Open this project's owner dashboard to manage private data.");
const conversionRequired = () =>
  new AccountRequestError("Export or delete this project's private data before sharing it.");
const removingManifests = new Set<string>();

const assertNotRemoving = (manifest: string) => {
  if (removingManifests.has(manifest)) throw new AccountRequestError("This project is being removed.");
};

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    },
  );

const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
};

const assertPrivateLocation = async (target: string, workspaceRoots: string[]) => {
  const path = await canonicalWorkspacePath(target);
  const roots = await Promise.all(workspaceRoots.map(canonicalWorkspacePath));
  const blocked = () =>
    new AccountRequestError(
      "Move the Prompt Studio state folder outside the shared project tree to save private data.",
    );
  if (roots.some((root) => inside(root, path))) throw blocked();
  for (let folder = path; ; folder = dirname(folder)) {
    if ((await exists(join(folder, ".git"))) || (await exists(join(folder, ".pstdio", "config.json")))) throw blocked();
    if (dirname(folder) === folder) break;
  }
};

/** Device-owned files never enter project records, snapshots, receipts or relay blob discovery. */
export const createProjectPrivateData = (input: {
  accountFile: string;
  deviceId: () => Promise<string>;
  isLocal: (projectId: string) => Promise<boolean>;
  workspaceRoots?: (projectId: string) => Promise<string[]>;
}) => {
  const paths = async (projectId: string) => {
    const root = join(`${input.accountFile}.private-projects`, identity(await input.deviceId()), identity(projectId));
    return { root, manifest: join(root, "manifest.json") };
  };
  const locked = async <T>(projectId: string, action: (path: Awaited<ReturnType<typeof paths>>) => Promise<T>) => {
    const path = await paths(projectId);
    return serializeNativeWrite(path.manifest, () => action(path));
  };
  const read = (manifest: string) =>
    readPrivateFile(manifest, schema, { sealed: false, decisionRequired: false, entries: [] });
  const hasPrivateFiles = async (root: string) => {
    const files = await readdir(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    return files.some((file) => file !== "manifest.json");
  };
  const needsOwnerDecision = async ({ root, manifest }: Awaited<ReturnType<typeof paths>>) => {
    const state = await read(manifest);
    return state.decisionRequired || state.entries.length > 0 || (await hasPrivateFiles(root));
  };
  const assertLocal = async (projectId: string, sealed: boolean) => {
    if (sealed || !(await input.isLocal(projectId)))
      throw new AccountRequestError("Private storage is available only in an independently local project.");
  };
  const requireOwner = (owner: boolean) => {
    if (!owner) throw ownerRequired();
  };
  return {
    storage(projectId: string, extensionId: string) {
      const find = (entries: z.infer<typeof reference>[], key: string) =>
        entries.find((entry) => entry.extensionId === extensionId && entry.key === key);
      return {
        read: (key: string) =>
          locked(projectId, async ({ root, manifest }) => {
            const state = await read(manifest);
            await assertLocal(projectId, state.sealed);
            const entry = find(state.entries, key);
            return entry ? readText(root, entry.file) : undefined;
          }),
        write: (key: string, value: string) =>
          locked(projectId, async ({ root, manifest }) => {
            assertNotRemoving(manifest);
            if (!key || key.length > 256 || typeof value !== "string" || Buffer.byteLength(value) > 1024 * 1024)
              throw new AccountRequestError("Private entries need a key and at most 1 MiB of text.");
            const state = await read(manifest);
            await assertLocal(projectId, state.sealed);
            await assertPrivateLocation(root, (await input.workspaceRoots?.(projectId)) ?? []);
            // A stable file replaces content without keeping old versions or orphan staging files.
            const file = identity(JSON.stringify([extensionId, key]));
            // Register the entry first: an interrupted write must still block conversion.
            if (!find(state.entries, key)) state.entries.push({ extensionId, key, file });
            state.decisionRequired = true;
            await writePrivateFile(manifest, state);
            await writePrivateFile(join(root, file), value);
          }),
        delete: (key: string) =>
          locked(projectId, async ({ root, manifest }) => {
            const state = await read(manifest);
            await assertLocal(projectId, state.sealed);
            const entry = find(state.entries, key);
            if (!entry) return;
            await rm(join(root, entry.file), { force: true });
            state.entries = state.entries.filter((item) => item !== entry);
            await writePrivateFile(manifest, state);
          }),
      };
    },
    status: async (projectId: string, owner: boolean) => {
      requireOwner(owner);
      return locked(projectId, async ({ manifest }) => {
        const state = await read(manifest);
        return {
          sealed: state.sealed,
          decisionRequired: state.decisionRequired,
          entries: state.entries.map(({ extensionId, key }) => ({ extensionId, key })),
        };
      });
    },
    export: (projectId: string, owner: boolean) =>
      locked(projectId, async ({ root, manifest }) => {
        requireOwner(owner);
        assertNotRemoving(manifest);
        const state = await read(manifest);
        await writePrivateFile(manifest, { ...state, sealed: true });
        // Export is an owner-only finite response, never a project save or durable command receipt.
        const entries = await Promise.all(
          state.entries.map(async ({ extensionId, key, file }) => {
            const text = await readText(root, file);
            // An interrupted save can leave a manifest entry before its first text is written.
            return text === undefined ? [] : [{ extensionId, key, text }];
          }),
        );
        return entries.flat();
      }),
    delete: (projectId: string, owner: boolean) =>
      locked(projectId, async ({ root, manifest }) => {
        requireOwner(owner);
        assertNotRemoving(manifest);
        // Persist the seal before removing bytes. Interrupted deletion remains blocked and retryable.
        // Explicit owner deletion also settles corrupt manifests; ordinary admission never repairs one.
        await writePrivateFile(manifest, { sealed: true, decisionRequired: true, entries: [] });
        for (const file of await readdir(root))
          if (file !== "manifest.json") await rm(join(root, file), { force: true });
        await writePrivateFile(manifest, { sealed: true, decisionRequired: false, entries: [] });
      }),
    withProjectRemoval: async <T>(projectId: string, remove: () => Promise<T>) => {
      const admitted = await locked(projectId, async (path) => {
        if (removingManifests.has(path.manifest) || (await needsOwnerDecision(path).catch(() => true))) return;
        removingManifests.add(path.manifest);
        return path.manifest;
      });
      if (!admitted) return null;
      try {
        // Providers may look up private status during cleanup. Only writes need the fence.
        return await remove();
      } finally {
        removingManifests.delete(admitted);
      }
    },
    seal: (projectId: string) =>
      locked(projectId, async ({ root, manifest }) => {
        assertNotRemoving(manifest);
        const state = await read(manifest);
        if (state.decisionRequired || state.entries.length) throw conversionRequired();
        if (await hasPrivateFiles(root)) throw conversionRequired();
        if (state.sealed) return;
        await writePrivateFile(manifest, { sealed: true, decisionRequired: false, entries: [] });
      }),
  };
};
