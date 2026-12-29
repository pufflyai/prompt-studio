import { homedir as osHomedir } from "node:os";
import { join, resolve } from "node:path";

export type PstPathsEnv = Record<string, string | undefined> & {
  HOME?: string | undefined;
  PST_HOME?: string | undefined;
  PSTDIO_HOME?: string | undefined;
};

type ResolvePstHomeInput = {
  env?: PstPathsEnv;
  homedir?: () => string;
  homedirPath?: string;
};

const resolveUserHome = (input: ResolvePstHomeInput = {}) => {
  const envHome = input.env?.HOME?.trim();
  if (envHome) return envHome;

  return input.homedirPath ?? input.homedir?.() ?? osHomedir();
};

export const expandHomePath = (value: string, homePath = resolveUserHome()) => {
  if (value === "~") return homePath;
  if (value.startsWith("~/")) return join(homePath, value.slice(2));

  return value;
};

export const normalizeEmbeddedFileName = (value: string) => value.replaceAll("\\", "/");

/** Bundled package directories stay stable when Bun's compile entry graph changes roots. */
export const relativeEmbeddedFileName = (value: string, directory: string) => {
  const name = normalizeEmbeddedFileName(value);
  const marker = `/${directory}/`;
  const start = name.indexOf(marker);
  return start === -1 ? undefined : name.slice(start + marker.length);
};

export const resolvePstHome = (input: ResolvePstHomeInput = {}) => {
  const env = input.env ?? process.env;
  const homePath = resolveUserHome({ ...input, env });
  const configured = (env.PSTDIO_HOME ?? env.PST_HOME)?.trim();

  return resolve(expandHomePath(configured || join(homePath, ".pstdio"), homePath));
};

export const resolvePstDbPath = (input: ResolvePstHomeInput = {}) => join(resolvePstHome(input), "pstdio.db");

export const resolvePstLogPath = (input: ResolvePstHomeInput = {}) => join(resolvePstHome(input), "logs.jsonl");

export const resolvePstRuntimeDescriptorPath = (input: ResolvePstHomeInput = {}) =>
  join(resolvePstHome(input), "runtime.json");

export { readPerformanceEndpointDescriptor } from "./performance-endpoint";

// This private descriptor exists only while desktop monitoring is enabled.
export const resolvePstPerformanceEndpoint = (input: ResolvePstHomeInput = {}) =>
  join(resolvePstHome(input), "performance", "endpoint.json");

export {
  isUpdateChannel,
  readUpdateChannel,
  UPDATE_CHANNELS,
  type UpdateChannel,
  updateChannelAvailable,
  writeUpdateChannel,
} from "./update-channel";

export const resolvePstUpdateChannelPath = (input: ResolvePstHomeInput = {}) =>
  join(resolvePstHome(input), "desktop", "update-channel.json");

export const resolvePstStatePath = (input: ResolvePstHomeInput = {}) => join(resolvePstHome(input), "state");

export const resolvePstStoragePath = (input: ResolvePstHomeInput = {}) => join(resolvePstHome(input), "storage");

export const resolvePstWorkspacesPath = (input: ResolvePstHomeInput = {}) => join(resolvePstHome(input), "workspaces");

// True when running inside a Bun `--compile`d standalone binary (embedded files present).
export const isPackagedRuntime = () => {
  try {
    const embeddedFiles = (globalThis as { Bun?: { embeddedFiles?: unknown } }).Bun?.embeddedFiles;
    return Array.isArray(embeddedFiles) && embeddedFiles.length > 0;
  } catch {
    return false;
  }
};

export { acquireFileMutationLock, withFileMutationLock, withFileMutationLockAsync } from "./file-mutation-lock";
export {
  currentFileMutationWorker,
  isFileMutationOwnerAlive,
  registerFileMutationWorker,
} from "./file-mutation-worker";
export { isProcessAlive, isProcessGroupAlive } from "./process-liveness";

export { applyRuntimeEnvironment, reservedRuntimeTokens } from "./runtime-environment";

// Short enough for sockaddr_un even with a long home directory.
export const invocationSocket = (pid: number) => `/tmp/pst-cli-${process.getuid!()}/${pid}.sock`;

export { type AssetBytesOwner, assetBytePaths, projectAssetByteRoot } from "./asset-byte-paths";
