import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { AssetOwner, AssetReference } from "pstdio-api-contracts";
import type { createAssetTransferService } from "../../services/asset-transfer-service";
import type { SessionsRouteDeps } from "./deps";

const maxInstructionBytes = 64 * 1024;
const segment = (id: string) => Buffer.from(id).toString("base64url");
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
};

const repositoryRoot = async (workspace: string) => {
  const cwd = await realpath(workspace);
  let ancestor = cwd;
  for (;;) {
    const marker = await lstat(join(ancestor, ".git")).catch((error: unknown) => {
      if (!missing(error)) throw error;
    });
    if (marker) return ancestor;
    const parent = dirname(ancestor);
    if (parent === ancestor) return cwd;
    ancestor = parent;
  }
};

const canonicalPath = async (path: string): Promise<string> => {
  try {
    return await realpath(path);
  } catch (error) {
    if (!missing(error)) throw error;
    return join(await canonicalPath(dirname(path)), basename(path));
  }
};

export const createSessionInstructionFiles = (
  root: string,
  assets: Pick<ReturnType<typeof createAssetTransferService>, "read">,
) => {
  const read = async (owner: AssetOwner, asset: AssetReference, signal?: AbortSignal) => {
    if (asset.mediaType !== "text/markdown" || asset.byteLength === 0 || asset.byteLength > maxInstructionBytes)
      throw new Error("Choose an AGENTS.md Markdown asset of at most 64 KiB.");
    const source = await assets.read(owner, asset, signal);
    const bytes = Buffer.from(await new Response(source).arrayBuffer());
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.trim() || text.includes("\0")) throw new Error("The agent instructions must be valid UTF-8 Markdown.");
    return bytes;
  };
  const boundary = async (workspaceRoot: string, components: string[] = []) => {
    const repo = await repositoryRoot(workspaceRoot);
    const storage = await canonicalPath(root);
    const output = await canonicalPath(join(storage, ...components));
    if (inside(repo, storage) || inside(repo, output))
      throw new Error("The agent instruction file must live outside the shared project tree.");
    return output;
  };

  const path = async (
    owner: AssetOwner,
    sessionId: string,
    asset: AssetReference,
    workspaceRoot: string,
    signal?: AbortSignal,
  ) => {
    signal?.throwIfAborted();
    if (!/^[a-f0-9]{64}$/.test(asset.sha256)) throw new Error("Invalid agent instruction asset.");
    const destination = await boundary(workspaceRoot, [
      segment(owner.workbenchId),
      segment(sessionId),
      asset.sha256,
      "AGENTS.md",
    ]);
    const cached = await lstat(destination).catch((error: unknown) => {
      if (!missing(error)) throw error;
    });
    if (cached?.isFile() && cached.size === asset.byteLength) {
      const current = await readFile(destination);
      if (createHash("sha256").update(current).digest("hex") === asset.sha256) return destination;
    }

    const bytes = await read(owner, asset, signal);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    const staging = join(dirname(destination), randomUUID());
    try {
      await writeFile(staging, bytes, { flag: "wx", mode: 0o400, signal });
      signal?.throwIfAborted();
      await rename(staging, destination);
    } finally {
      await rm(staging, { force: true });
    }
    return destination;
  };
  return {
    assertOutsideWorkspace: boundary,
    validate: async (...input: Parameters<typeof read>) => {
      await read(...input);
    },
    path,
    removeSession: (projectId: string, sessionId: string) =>
      rm(join(root, segment(projectId), segment(sessionId)), { recursive: true, force: true }),
    removeProject: (projectId: string) => rm(join(root, segment(projectId)), { recursive: true, force: true }),
  };
};

export const resolveSessionInstructionPath = async (
  deps: Partial<Pick<SessionsRouteDeps, "sessionQueueEntriesService" | "sessionInstructionFiles">>,
  sessionId: string,
  workspaceRoot?: string,
  signal?: AbortSignal,
) => {
  const binding = await deps.sessionQueueEntriesService?.getSessionInstruction?.(sessionId);
  if (!binding) return undefined;
  if (!binding.project_id || !workspaceRoot || !deps.sessionInstructionFiles)
    throw new Error("The session instruction file is unavailable.");
  return deps.sessionInstructionFiles.path(
    { workbenchId: binding.project_id, extensionId: binding.extension_id },
    sessionId,
    binding.asset,
    workspaceRoot,
    signal,
  );
};
