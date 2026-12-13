import { lstat, mkdir, realpath, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import type { PreviewDockerTarget } from "./isolation-cleanup";

const recordDirectory = "isolated-previews";
const workspaceIdentity = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const previewKinds = {
  container: { label: "Docker container", icon: "component" },
  volume: { label: "Docker volume", icon: "archive" },
  network: { label: "Docker network", icon: "workflow" },
  image: { label: "Docker image", icon: "layers" },
  builder: { label: "Docker build cache", icon: "wrench" },
  scratch: { label: "Scratch folder", icon: "folder" },
} as const;

export type PreviewResource = { kind: keyof typeof previewKinds; name: string };
export type PreviewRecord = PreviewDockerTarget & {
  generation: string;
  resources: PreviewResource[];
  state: "starting" | "active" | "cleanup-pending";
  scratchRoot: string;
  legacyScratch?: true;
  legacyScratchRoot?: string;
  ownsBuilder?: true;
};

export const previewResourceType = "isolated-preview-resource";

export const workspaceKey = (id: string) => {
  if (!workspaceIdentity.test(id)) throw new Error("Workspace ID is invalid.");
  return id.toLowerCase();
};

export const stackNameFrom = (id: string) => `pstdio-${workspaceKey(id)}`;

const files = (ctx: ExtensionContextBase) => {
  if (!ctx.extensionFiles) throw new Error("An isolated preview needs local project storage.");
  return ctx.extensionFiles;
};

const recordPath = (workspaceId: string, slot: number) =>
  `${recordDirectory}/${workspaceKey(workspaceId)}.${slot}.json`;
const validResource = (value: PreviewResource | null) =>
  value && Object.hasOwn(previewKinds, value.kind) && typeof value.name === "string" && Boolean(value.name);

const validPreview = (record: PreviewRecord | null) =>
  !!record &&
  typeof record.dockerContext === "string" &&
  Boolean(record.dockerContext.trim()) &&
  typeof record.dockerDaemonId === "string" &&
  Boolean(record.dockerDaemonId.trim()) &&
  typeof record.generation === "string" &&
  workspaceIdentity.test(record.generation) &&
  ["starting", "active", "cleanup-pending"].includes(record.state) &&
  typeof record.scratchRoot === "string" &&
  resolve(record.scratchRoot) === record.scratchRoot &&
  (record.legacyScratch === undefined || record.legacyScratch === true) &&
  (record.legacyScratchRoot === undefined ||
    (typeof record.legacyScratchRoot === "string" && resolve(record.legacyScratchRoot) === record.legacyScratchRoot)) &&
  (record.ownsBuilder === undefined || record.ownsBuilder === true) &&
  Array.isArray(record.resources) &&
  record.resources.every(validResource);

type PreviewSnapshot = { revision: number; record: PreviewRecord };

const parseSnapshot = (text: string, slot: number) => {
  try {
    const saved = JSON.parse(text) as PreviewSnapshot | null;
    if (
      saved &&
      Number.isSafeInteger(saved.revision) &&
      saved.revision > 0 &&
      saved.revision % 2 === slot &&
      validPreview(saved.record)
    )
      return saved;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
};

// The file mount can tear a write when the host stops. Keep the previous complete snapshot in the other slot.
const readSnapshot = async (ctx: ExtensionContextBase, id: string) => {
  const mount = files(ctx);
  const snapshots = await Promise.all(
    [0, 1].map(async (slot) => {
      const path = recordPath(id, slot);
      if (await mount.exists(path)) {
        const text = await mount.readText(path).catch((error: unknown) => {
          if (!isAbsent(error)) throw error;
        });
        if (text) return parseSnapshot(text, slot);
      }
    }),
  );
  const [even, odd] = snapshots;
  return even && (!odd || even.revision > odd.revision) ? even : odd;
};

export const readPreview = async (ctx: ExtensionContextBase, id: string) => (await readSnapshot(ctx, id))?.record;

export const writePreview = async (ctx: ExtensionContextBase, id: string, record: PreviewRecord) => {
  const revision = ((await readSnapshot(ctx, id))?.revision ?? 0) + 1;
  await files(ctx).writeText(recordPath(id, revision % 2), JSON.stringify({ revision, record }));
};

export const forgetPreview = async (ctx: ExtensionContextBase, id: string) => {
  const current = await readSnapshot(ctx, id);
  const latest = (current?.revision ?? 0) % 2;
  const mount = files(ctx);
  for (const slot of [1 - latest, latest]) {
    const path = recordPath(id, slot);
    if (await mount.exists(path)) {
      await mount.delete(path).catch((error: unknown) => {
        if (!isAbsent(error)) throw error;
      });
    }
  }
};

export const listPreviews = async (ctx: ExtensionContextBase) => {
  const previews = await files(ctx).list(`${recordDirectory}/*.json`);
  return new Set(
    previews.map(({ path }) => basename(path).replace(/\.[01]\.json$/, "")).filter((id) => workspaceIdentity.test(id)),
  );
};

export const previewResourceRef = (ctx: ExtensionContextBase, id: string, resource: PreviewResource): ResourceRef => ({
  type: previewResourceType,
  id: `${workspaceKey(id)}:${resource.kind}:${resource.name}`,
  extensionId: ctx.extensionId,
  projectId: ctx.project.id,
  label: resource.kind === "scratch" ? "Isolated preview scratch" : resource.name,
  icon: previewKinds[resource.kind].icon,
});

export const findPreviewResource = async (ctx: ExtensionContextBase, ref?: ResourceRef) => {
  if (ref?.type !== previewResourceType || (ref.extensionId && ref.extensionId !== ctx.extensionId)) return;
  const workspaceId = ref.id.split(":", 1)[0]!;
  if (!workspaceIdentity.test(workspaceId)) return;
  const record = await readPreview(ctx, workspaceId);
  const resource = record?.resources.find((item) => previewResourceRef(ctx, workspaceId, item).id === ref.id);
  if (record && resource) return { workspaceId, record, resource, label: previewKinds[resource.kind].label };
};

const runtimeHome = () => {
  const userHome = process.env.HOME?.trim() || homedir();
  const configured = process.env.PSTDIO_HOME?.trim();
  if (configured === "~") return resolve(userHome);
  if (configured?.startsWith("~/")) return resolve(userHome, configured.slice(2));
  return resolve(configured || join(userHome, ".pstdio"));
};

const isAbsent = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

export const legacyPreviewScratch = async (worktreePath: string, stackName: string) => {
  let directory = await realpath(worktreePath);
  for (const component of ["__test-tmp__", "dev-isolated", stackName]) {
    directory = join(directory, component);
    const stat = await lstat(directory).catch((error: unknown) => {
      if (!isAbsent(error)) throw error;
    });
    if (!stat) return;
    if (!stat.isDirectory()) throw new Error("Legacy preview scratch is not a plain directory.");
  }
  return directory;
};

const canonicalLocation = (path: string): Promise<string> =>
  realpath(path).catch(async (error: unknown) => {
    if (!isAbsent(error)) throw error;
    return join(await canonicalLocation(dirname(path)), basename(path));
  });

export const initializeScratchRoot = async (sources: string[]) => {
  const home = await canonicalLocation(runtimeHome());
  const scratch = join(home, "scratch");
  for (const source of new Set(sources)) {
    const path = relative(await realpath(source), scratch);
    if (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`))
      throw new Error("Preview scratch must be outside project sources.");
  }
  await mkdir(home, { recursive: true, mode: 0o700 });
  return home;
};

const scratchDirectory = async (scope: string, create: boolean) => {
  if (create)
    await mkdir(scope, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
  const stat = await lstat(scope).catch((error: unknown) => {
    if (!isAbsent(error)) throw error;
  });
  const uid = process.getuid?.();
  if (!stat) return false;
  if (!stat.isDirectory() || (uid !== undefined && (stat.uid !== uid || (stat.mode & 0o022) !== 0)))
    throw new Error("Preview scratch must be a private directory on this machine.");
  return true;
};

const previewScratch = async (home: string, workspaceId: string, create: boolean) => {
  const actual = await realpath(home).catch((error: unknown) => {
    if (create || !isAbsent(error)) throw error;
  });
  if (!actual) return;
  if (actual !== home) throw new Error("Preview scratch root has moved.");
  const scratch = join(home, "scratch");
  const workspace = join(scratch, workspaceKey(workspaceId));
  const owned = join(workspace, "pstdio-dev");
  if (!(await scratchDirectory(scratch, create)) || !(await scratchDirectory(workspace, create))) return;
  if (await scratchDirectory(owned, create)) return owned;
};

export const createPreviewScratch = async (home: string, workspaceId: string) => {
  const path = await previewScratch(home, workspaceId, true);
  if (!path) throw new Error("Could not allocate preview scratch.");
  return path;
};

export const releasePreviewScratch = async (home: string, workspaceId: string) => {
  const path = await previewScratch(home, workspaceId, false);
  if (!path) return;
  await rm(path, { force: true, recursive: true });
};

export const releaseLegacyPreviewScratch = async (worktreePath: string, stackName: string) => {
  const canonicalWorktree = await realpath(worktreePath).catch((error: unknown) => {
    if (!isAbsent(error)) throw error;
  });
  if (!canonicalWorktree) return;
  if (canonicalWorktree !== worktreePath) throw new Error("Legacy preview scratch root has moved.");
  const path = await legacyPreviewScratch(worktreePath, stackName).catch((error: unknown) => {
    if (!isAbsent(error)) throw error;
  });
  if (path) await rm(path, { force: true, recursive: true });
};
