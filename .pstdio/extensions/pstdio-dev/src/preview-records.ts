import { lstat, mkdir, realpath, rm, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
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
  cleanupPending?: true;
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

const recordPath = (workspaceId: string) => `${recordDirectory}/${workspaceKey(workspaceId)}.json`;
const validResource = (value: PreviewResource | null) =>
  value && Object.hasOwn(previewKinds, value.kind) && typeof value.name === "string" && Boolean(value.name);

export const readPreview = async (ctx: ExtensionContextBase, id: string): Promise<PreviewRecord | undefined> => {
  const path = recordPath(id);
  const mount = files(ctx);
  if (!(await mount.exists(path))) return;
  const record = JSON.parse(await mount.readText(path)) as PreviewRecord;
  if (
    !record ||
    typeof record.dockerContext !== "string" ||
    !record.dockerContext.trim() ||
    typeof record.dockerDaemonId !== "string" ||
    !record.dockerDaemonId.trim() ||
    typeof record.generation !== "string" ||
    !workspaceIdentity.test(record.generation) ||
    (record.cleanupPending !== undefined && record.cleanupPending !== true) ||
    !Array.isArray(record.resources) ||
    !record.resources.every(validResource)
  ) {
    throw new Error("The isolated preview cleanup record is invalid.");
  }
  return record;
};

export const writePreview = (ctx: ExtensionContextBase, id: string, record: PreviewRecord) =>
  files(ctx).writeText(recordPath(id), JSON.stringify(record));

export const forgetPreview = (ctx: ExtensionContextBase, id: string) => files(ctx).delete(recordPath(id));

export const listPreviews = async (ctx: ExtensionContextBase) => {
  const previews = await files(ctx).list(`${recordDirectory}/*.json`);
  return previews
    .map(({ path }) => path.slice(recordDirectory.length + 1, -".json".length))
    .filter((id) => workspaceIdentity.test(id));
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
  const configured = process.env.PSTDIO_HOME?.trim();
  if (configured?.startsWith("~/")) return resolve(homedir(), configured.slice(2));
  return configured ? resolve(configured) : join(homedir(), ".pstdio");
};

const isAbsent = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

export const requirePreviewScratchOutsideSources = async (sources: string[]) => {
  const home = runtimeHome();
  const actualHome = await realpath(home).catch((error: unknown) => {
    if (!isAbsent(error)) throw error;
    return home;
  });
  const scratch = join(actualHome, "scratch");
  for (const source of new Set(sources)) {
    const path = relative(await realpath(source), scratch);
    if (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`))
      throw new Error("Preview scratch must be outside project sources.");
  }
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

const previewScratch = async (workspaceId: string, create: boolean) => {
  const home = runtimeHome();
  if (create) await mkdir(home, { recursive: true, mode: 0o700 });
  const scratch = join(home, "scratch");
  const workspace = join(scratch, workspaceKey(workspaceId));
  const owned = join(workspace, "pstdio-dev");
  if (!(await scratchDirectory(scratch, create)) || !(await scratchDirectory(workspace, create))) return;
  if (await scratchDirectory(owned, create)) return owned;
};

export const createPreviewScratch = async (workspaceId: string) => {
  const path = await previewScratch(workspaceId, true);
  if (!path) throw new Error("Could not allocate preview scratch.");
  return path;
};

export const releasePreviewScratch = async (workspaceId: string) => {
  const path = await previewScratch(workspaceId, false);
  if (!path) return;
  await rm(path, { force: true, recursive: true });
  await rmdir(join(path, "..")).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error;
  });
};
