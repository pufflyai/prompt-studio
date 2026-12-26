import { expect, test } from "bun:test";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { agentWorkspace } from "./agent-workspace";
import { recallAgent } from "./recall";
import { routineFixture } from "./routine.test-fixture";
import { address, agentKey, saveRecords } from "./storage";

test("recall rechecks bounded agent membership, retains source evidence and exposes incomplete coverage while Off", async () => {
  const f = await routineFixture();
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  const scopes: unknown[] = [];
  f.ctx.sessions.query = async (input) => {
    scopes.push(input);
    expect(input?.limit).toBe(50);
    expect(input?.anchor?.id).toBe(f.agent.id);
    return { items: [{ id: "associated" }] as never, nextCursor: "sessions-2" };
  };
  let calls = 0;
  f.ctx.sessions.history.search = async (input) => {
    expect(input.selection.sessionIds).toEqual(["associated"]);
    expect(input).toMatchObject({ query: "needle", outcome: "completed", maxBytes: 32 });
    calls++;
    return {
      items: [{ sessionId: "associated", messageId: "source", role: "assistant", excerpt: "needle", truncated: false }],
      nextCursor: calls === 1 ? "host-page-2" : null,
      coverage: "partial",
      unavailable: [{ sessionId: "associated", code: "oversized_message" }],
      scannedBytes: 100,
    };
  };
  const input = { agentId: f.agent.id, query: "needle", outcome: "completed" as const, maxBytes: 32 };
  const first = await recallAgent(f.ctx, input);
  expect(first).toMatchObject({ coverage: "partial", selection: { count: 1, limit: 50 } });
  expect(first.items[0]?.source.resource.id).toBe("associated");
  expect(first.items[0]?.requestId).toBeUndefined();
  const second = await recallAgent(f.ctx, { ...input, cursor: first.nextCursor! });
  expect(second.nextCursor).toBeTruthy();
  expect(scopes).toHaveLength(2);
  await expect(recallAgent(f.ctx, { ...input, query: "other", cursor: first.nextCursor! })).rejects.toThrow(
    "stale_recall_cursor",
  );
  await expect(recallAgent(f.ctx, { ...input, cursor: "forged" })).rejects.toThrow("stale_recall_cursor");
});

test("recall reports unsupported host capability without reading whole conversations", async () => {
  const f = await routineFixture();
  f.ctx.sessions.history = undefined as never;
  f.ctx.sessions.query = async () => {
    throw new Error("must not scan metadata without bounded history");
  };
  expect(await recallAgent(f.ctx, { agentId: f.agent.id, query: "needle" })).toMatchObject({
    available: false,
    code: "bounded_history_unavailable",
    coverage: "unavailable",
    items: [],
    nextCursor: null,
  });
});

test("every new Supervisor workspace explains how to browse and search its own history without changing saved instructions", async () => {
  const { ctx, agent } = await routineFixture();
  ctx.workspaces.getDefault = async () => ({ id: "workspace", projectId: ctx.projectId, rootPath: process.cwd() });
  const workspaceId = crypto.randomUUID();
  await agentWorkspace.create(ctx, {
    projectId: ctx.projectId,
    operationId: crypto.randomUUID(),
    workspaceId,
    params: { agentId: agent.id, identityRevision: agent.identityRevision, memoryRevision: agent.memoryRevision },
  });
  const dir = `agent-workspaces/${agent.id}/${workspaceId}`;
  const guide = await ctx.extensionFiles!.readText(`${dir}/AGENTS.md`);
  expect((await ctx.extensionFiles!.readText(`${dir}/CLAUDE.md`)).trim()).toBe("@AGENTS.md");
  expect(guide).toContain('pst pstdio.session-browser rename --session-id "$PSTDIO_SESSION_ID" --title "supervisor: ');
  expect(guide).toContain(`pst sessions list --anchor-type persistent-agent --anchor-id ${agent.id} --archived --json`);
  expect(guide).toContain(`pst pstdio.agents recall --agent-id ${agent.id} --query`);
  expect(await ctx.extensionFiles!.readText(`${dir}/INSTRUCTIONS.md`)).toBe("Stay precise");
});

test("only the assigned device can resume a retained workspace while Supervisor deletion is pending", async () => {
  const { ctx, agent } = await routineFixture();
  ctx.workspaces.getDefault = async () => ({ id: "workspace", projectId: ctx.projectId, rootPath: process.cwd() });
  const input = {
    projectId: ctx.projectId,
    operationId: crypto.randomUUID(),
    workspaceId: crypto.randomUUID(),
    params: { agentId: agent.id, identityRevision: agent.identityRevision, memoryRevision: agent.memoryRevision },
  };
  const { providerRef } = await agentWorkspace.create(ctx, input);
  await saveRecords(ctx.storage, [
    {
      target: (await ctx.storage.records.get(address(ctx.storage.records, agentKey(agent.id))))!,
      set: { "/deleting": true },
    },
  ]);
  const resolve = () => agentWorkspace.resolve(ctx, { ...input, providerRef });
  expect((await resolve()).state).toBe("ready");
  await expect(agentWorkspace.create(ctx, { ...input, workspaceId: crypto.randomUUID() })).rejects.toThrow("deletion");
  ctx.workspaces.getDevice = async () => ({ deviceId: "other", deviceName: "Other" });
  await expect(resolve()).rejects.toThrow("device");
});
