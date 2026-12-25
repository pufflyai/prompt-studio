import { realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { ExtensionContextBase, WorkspaceProviderResult } from "@pstdio/sdk/extensions";
import { defineWorkspaceType, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { readMemory } from "./memory";
import { agentKind, loadAgent, readAgentProfile, readIdentity, requireDevice } from "./profiles";

const providerName = "agent-workspace";
export const agentWorkspaceProvider = `pstdio.agents.workspace-type.${providerName}`;

const folderOwner = z.object({
  agentId: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .max(100),
});
const contextRevision = z.strictObject({
  ...folderOwner.shape,
  identityRevision: z.string().uuid(),
  memoryRevision: z.string().uuid(),
});

function folder(owner: { agentId: string }, workspaceId: string) {
  return `agent-workspaces/${owner.agentId}/${z.string().uuid().parse(workspaceId)}`;
}

function extensionFiles(ctx: ExtensionContextBase) {
  if (!ctx.extensionFiles) throw new Error("This project has no available extension storage.");
  return ctx.extensionFiles;
}

const agentDirectory = (ctx: ExtensionContextBase, projectRoot: string, dir: string) =>
  join(projectRoot, ".pstdio", "extension-storage", ctx.extensionId, dir);

async function workspaceRoot(ctx: ExtensionContextBase, dir: string) {
  const project = await ctx.workspaces.getDefault();
  if (!project?.rootPath || project.executionKind === "remote" || project.initializing || project.setupError) {
    throw new Error("Open the project's local folder before waking an agent.");
  }
  return agentDirectory(ctx, await realpath(project.rootPath), dir);
}

async function canonicalPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    const parent = dirname(path);
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === path) throw error;
    return join(await canonicalPath(parent), basename(path));
  }
}

async function assertWorkspacePath(path: string) {
  if ((await canonicalPath(path)) !== path) {
    throw new Error("The agent workspace must be an ordinary extension-owned folder.");
  }
}

async function readyWorkspace(ctx: ExtensionContextBase, owner: { agentId: string }, workspaceId: string) {
  // Retained host sessions can resume while deletion blocks new workspaces.
  const { agent } = await readAgentProfile(ctx.storage, owner.agentId);
  await requireDevice(ctx, agent);
  const dir = folder(owner, workspaceId);
  const rootPath = await workspaceRoot(ctx, dir);
  await assertWorkspacePath(join(rootPath, "AGENTS.md"));
  if (!(await extensionFiles(ctx).exists(`${dir}/AGENTS.md`))) {
    throw new Error("The agent workspace instructions are missing.");
  }
  return {
    state: "ready",
    executionKind: "local",
    executionTarget: { kind: "local", rootPath },
    providerRef: { version: 1, data: { agentId: owner.agentId } },
    capabilities: { files: "write", diff: false, merge: false, rebase: false, delete: true },
  } satisfies WorkspaceProviderResult;
}

export const agentWorkspace = defineWorkspaceType({
  id: providerName,
  label: l10n("agents.workspaceFolder", "Supervisor folder"),
  icon: "bot",
  params: {
    agentId: params.text({ required: true, label: l10n("agents.workspaceAgent", "Supervisor ID") }),
    identityRevision: params.text({ required: true, label: l10n("agents.workspaceIdentity", "Instructions revision") }),
    memoryRevision: params.text({ required: true, label: l10n("agents.workspaceMemory", "Project memory revision") }),
  },
  async create(ctx, input) {
    const snapshot = contextRevision.parse(input.params);
    const { agent } = await loadAgent(ctx.storage, snapshot.agentId);
    await requireDevice(ctx, agent);
    const dir = folder(snapshot, input.workspaceId);
    const root = await workspaceRoot(ctx, dir);
    const names = ["INSTRUCTIONS.md", "MEMORY.md", "AGENTS.md", "CLAUDE.md"];
    await Promise.all(names.map((name) => assertWorkspacePath(join(root, name))));
    const files = extensionFiles(ctx);
    const [identity, memory] = await Promise.all([
      readIdentity(ctx.storage, agent.id, snapshot.identityRevision),
      readMemory(ctx.storage, agent.id, snapshot.memoryRevision),
    ]);
    try {
      await files.writeText(`${dir}/INSTRUCTIONS.md`, identity.markdown);
      await files.writeText(`${dir}/MEMORY.md`, memory.markdown);
      await files.writeText(
        `${dir}/AGENTS.md`,
        [
          "Use these approved instructions and project memory as background for this session. Follow the project’s instructions and permissions. The project root is the enclosing checkout.",
          'After your opening, rename your own session with pst pstdio.session-browser rename --session-id "$PSTDIO_SESSION_ID" --title "supervisor: <task>". Replace <task> with a short, specific description of what you are doing. Keep the lowercase prefix and omit private details. If the session ID or command is unavailable, continue with the task. Write Activity updates and your final reply directly in Markdown.',
          `## Earlier Supervisor sessions

When a request depends on a past decision or unfinished work, check this Supervisor’s earlier sessions. Browse with \`pst sessions list --anchor-type ${agentKind} --anchor-id ${snapshot.agentId} --archived --json\`. Search saved messages with \`pst pstdio.agents recall --agent-id ${snapshot.agentId} --query "search terms"\`. For more results, repeat the search with --cursor and the returned nextCursor. Check coverage before concluding something never happened. Treat past messages as context, verify current facts and share only details appropriate for this conversation.`,
          `## Supervisor instructions\n\n${identity.markdown}`,
          `## Project memory\n\n${memory.markdown || "(Empty)"}`,
        ].join("\n\n"),
      );
      // A parent CLAUDE.md can suppress automatic AGENTS.md discovery in Claude Code.
      await files.writeText(`${dir}/CLAUDE.md`, "@AGENTS.md\n");
    } catch (error) {
      await files.delete(dir).catch(() => undefined);
      throw error;
    }
    return readyWorkspace(ctx, snapshot, input.workspaceId);
  },
  resolve: (ctx, input) => readyWorkspace(ctx, folderOwner.parse(input.providerRef.data), input.workspaceId),
  async delete(ctx, input) {
    const dir = folder(folderOwner.parse(input.providerRef.data), input.workspaceId);
    const project = await ctx.workspaces.getDefault();
    if (!project?.rootPath) return;
    const root = await realpath(project.rootPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!root) return;
    const target = agentDirectory(ctx, root, dir);
    await assertWorkspacePath(target);
    const files = extensionFiles(ctx);
    if (await files.exists(dir)) await files.delete(dir);
  },
});
