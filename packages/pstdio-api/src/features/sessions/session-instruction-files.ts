import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { AssetOwner, AssetReference } from "pstdio-api-contracts";
import type { createAssetTransferService } from "../../services/asset-transfer-service";
import { serializeFiles } from "../../services/shared-files/file-state";
import { hasWorkspaceBinding } from "../workspaces/workspace-config";
import type { SessionsRouteDeps } from "./deps";
import { HarnessParamError } from "./harness-params";

const maxInstructionBytes = 64 * 1024;
const segment = (id: string) => Buffer.from(id).toString("base64url");
const projectInstructionKey = (id: string) => `project-instructions:${id}`;
const instructionFileKey = (id: string) => `session-instructions:${id}`;
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
};

const directoryExists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: unknown) => {
      if (missing(error) || (error as NodeJS.ErrnoException).code === "ENOTDIR") return false;
      throw error;
    },
  );

const enclosingWorkspaces = async (directory: string, known: Map<string, boolean>) => {
  const trees: string[] = [];
  for (let ancestor = directory; ancestor !== dirname(ancestor); ancestor = dirname(ancestor)) {
    if (!known.has(ancestor)) {
      const shared = (await directoryExists(join(ancestor, ".git"))) || (await hasWorkspaceBinding(ancestor));
      known.set(ancestor, shared);
    }
    if (known.get(ancestor)) trees.push(ancestor);
  }
  return trees;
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
  assets: Pick<
    ReturnType<typeof createAssetTransferService>,
    "read" | "stageSessionInstructions" | "withProjectInstructionRemoval" | "withVerifiedVersion"
  >,
  getDefaultWorkspace: SessionsRouteDeps["workspaceService"]["getDefault"],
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
  const boundary = async (projectId: string, workspaceRoot: string) => {
    const home = await getDefaultWorkspace(projectId);
    if (!home?.root_path) throw new Error("Cannot identify the shared project tree for agent instructions.");
    const known = new Map<string, boolean>();
    const roots = await Promise.all([canonicalPath(home.root_path), canonicalPath(workspaceRoot)]);
    const trees = [...roots];
    for (const root of roots) trees.push(...(await enclosingWorkspaces(root, known)));
    return async (locations: readonly string[]) => {
      for (const location of locations) {
        const canonical = await canonicalPath(location);
        if (trees.some((tree) => inside(tree, canonical)) || (await enclosingWorkspaces(canonical, known)).length)
          throw new Error("The agent instruction file must live outside the shared project tree.");
      }
    };
  };

  const stage = async (owner: AssetOwner, workspaceRoot: string, markdown: string, signal?: AbortSignal) => {
    const blob = new Blob([markdown], { type: "text/markdown" });
    if (!markdown.trim() || markdown.includes("\0") || blob.size > maxInstructionBytes)
      throw new Error("Choose nonempty UTF-8 Markdown for AGENTS.md of at most 64 KiB.");
    const assertOutside = await boundary(owner.workbenchId, workspaceRoot);
    await assertOutside([root]);
    return assets.stageSessionInstructions(owner, blob, signal, assertOutside);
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
    const destination = await canonicalPath(
      join(root, segment(owner.workbenchId), segment(sessionId), asset.sha256, "AGENTS.md"),
    );
    const assertOutside = await boundary(owner.workbenchId, workspaceRoot);
    await assertOutside([root, destination]);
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
    withVerifiedVersion: assets.withVerifiedVersion,
    stage: (owner: AssetOwner, workspaceRoot: string, markdown: string, signal?: AbortSignal) =>
      serializeFiles(projectInstructionKey(owner.workbenchId), () => stage(owner, workspaceRoot, markdown, signal)),
    path: (...[owner, ...args]: Parameters<typeof path>) =>
      serializeFiles(projectInstructionKey(owner.workbenchId), () => path(owner, ...args)),
    withProjectRemoval: <Result>(
      projectId: string,
      remove: (prepare: () => Promise<() => Promise<void>>) => Promise<Result>,
    ) =>
      serializeFiles(projectInstructionKey(projectId), () => assets.withProjectInstructionRemoval(projectId, remove)),
    removeSession: (projectId: string, sessionId: string) =>
      serializeFiles(instructionFileKey(sessionId), () =>
        rm(join(root, segment(projectId), segment(sessionId)), { recursive: true, force: true }),
      ),
    removeProject: (projectId: string) => rm(join(root, segment(projectId)), { recursive: true, force: true }),
  };
};

export const publishWithSessionInstruction = <Result>(
  deps: Pick<SessionsRouteDeps, "sessionInstructionFiles">,
  projectId: string,
  binding: { extension_id: string; asset: AssetReference } | undefined,
  publish: () => Promise<Result>,
  signal?: AbortSignal,
) => {
  if (!binding) return publish();
  if (!deps.sessionInstructionFiles) throw new Error("The session instruction store is unavailable.");
  return deps.sessionInstructionFiles.withVerifiedVersion(
    { workbenchId: projectId, extensionId: binding.extension_id },
    binding.asset,
    publish,
    signal,
  );
};

export const resolveSessionInstructionPath = (
  deps: Partial<Pick<SessionsRouteDeps, "sessionQueueEntriesService" | "sessionInstructionFiles">>,
  sessionId: string,
  workspaceRoot?: string,
  signal?: AbortSignal,
) =>
  serializeFiles(instructionFileKey(sessionId), async () => {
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
  });

export const assertSessionInstructionHarness = async (
  deps: Pick<SessionsRouteDeps, "sessionQueueEntriesService" | "harnessRegistry">,
  session: { id: string; project_id: string | null },
  agentId: string,
) => {
  if (!(await deps.sessionQueueEntriesService?.getSessionInstruction?.(session.id))) return;
  const projectId = session.project_id ?? undefined;
  const harness = await deps.harnessRegistry.get(agentId, { projectId });
  if (!(await harness?.capabilities({ projectId }))?.includes("SessionInstructionFile"))
    throw new HarnessParamError("This harness cannot discover the session's AGENTS.md file.");
};
