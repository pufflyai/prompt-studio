import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_DATA_TABLE_SETTINGS, type ExtensionSession } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentWorkspace, agentWorkspaceProvider } from "./agent-workspace";
import { memoryApply, wake } from "./commands";
import { editorViews } from "./editors";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { applyMemory, readMemory, rollbackMemory } from "./memory";
import { agentRef, configureAgent, createAgent } from "./profiles";
import { readRun, reconcileRun, wakeAgent } from "./runs";
import { views } from "./views";

const codex = { harnessId: "pstdio.harness-codex.harness.codex", model: "test-codex-model" };
const claude = { harnessId: "pstdio.harness-claude-code.harness.claude-code" };
const workspace = { id: "workspace-1", projectId: "test-project", rootPath: "/workspace" };
const provenance = [{ kind: "user-authored" as const }];

async function fixture() {
  const submitted: Parameters<ReturnType<typeof makeCommandContext>["sessions"]["create"]>[0][] = [];
  const provisioned: Parameters<ReturnType<typeof makeCommandContext>["workspaces"]["create"]>[0][] = [];
  let fail = false;
  let status: ExtensionSession["status"] = "in_progress";
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex]);
  const ctx = makeCommandContext({
    projectId: workspace.projectId,
    storage,
    params: {},
    overrides: {
      extensionId: "pstdio.agents",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        get: async (id) => (id === workspace.id ? workspace : null),
        getDefault: async () => workspace as never,
        create: async (input) => {
          provisioned.push(input);
          return { id: `agent-workspace-${provisioned.length}`, rootPath: "/workspace/agent-folder" } as never;
        },
        delete: async () => {},
        getCapacity: async () => ({ deviceId: "device-1", deviceName: "Local", activeCount: 0, limit: null }),
      },
      sessions: {
        create: async (input) => {
          submitted.push(input);
          if (fail) throw new Error("Session creation response lost");
          return { id: `session-${submitted.length}` } as never;
        },
        get: async (id) => ({ id, status }) as never,
        query: async () => ({ items: [], nextCursor: null }),
      },
    },
  });
  const agent = await createAgent(ctx, {
    name: "Architect",
    identity: "Keep changes small.",
    harness: codex,
    workspaceId: workspace.id,
  });
  return {
    ctx,
    agent,
    submitted,
    provisioned,
    loseResponse: () => {
      fail = true;
    },
    endSession: (terminal: ExtensionSession["status"] = "completed") => {
      status = terminal;
    },
  };
}

describe("approved project knowledge", () => {
  test("finds the new agent and its initial memory through the project’s indexed pages", async () => {
    const { ctx, agent } = await fixture();
    const profiles = await ctx.storage.records.query({
      index: "agents",
      where: { field: "deviceId", op: "eq", value: agent.deviceId },
      fields: ["id", "harness", "model"],
    });
    expect(profiles.records.map(({ fields }) => fields)).toEqual([
      { id: agent.id, harness: codex.harnessId, model: codex.model },
    ]);
    const revisions = await ctx.storage.records.query({
      index: "memory-revisions",
      where: { field: "agentId", op: "eq", value: agent.id },
    });
    expect(revisions.records).toHaveLength(1);
  });

  test("accepts an exact Unicode limit and rejects an over-capacity batch without changing the saved revision", async () => {
    const { ctx, agent } = await fixture();
    const saved = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "fact", content: "e\u0301".repeat(2200), provenance },
    ]);
    expect(saved).toMatchObject({ used: 2200, limit: 2200, markdown: "é".repeat(2200) });

    await expect(
      applyMemory(ctx.storage, agent.id, saved.revision, [
        { kind: "replace", entryId: "fact", content: "é".repeat(2199), provenance },
        { kind: "add", entryId: "second", content: "x", provenance },
      ]),
    ).rejects.toThrow("free 2");
    expect(await readMemory(ctx.storage, agent.id)).toEqual(saved);
  });

  test("publishes only one competing batch and rolls back through a distinct revision", async () => {
    const { ctx, agent } = await fixture();
    const changes = ["Keep the contract", "Use the public API"].map((content) =>
      applyMemory(ctx.storage, agent.id, agent.memoryRevision, [{ kind: "add", entryId: "fact", content, provenance }]),
    );
    const settled = await Promise.allSettled(changes);
    expect(settled.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(settled.filter(({ status }) => status === "rejected")).toHaveLength(1);
    const current = await readMemory(ctx.storage, agent.id);
    const rolledBack = await rollbackMemory(ctx.storage, agent.id, current.revision, agent.memoryRevision);
    expect(rolledBack.markdown).toBe("");
    expect(rolledBack.revision).not.toBe(agent.memoryRevision);
    expect((await readMemory(ctx.storage, agent.id, current.revision)).markdown).toBe(current.markdown);
  });

  test("reapplies edits to a reviewed revision when another editor deleted touched entries", async () => {
    const { ctx, agent } = await fixture();
    const opened = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "edited", content: "Opening edited entry", provenance },
      { kind: "add", entryId: "removed", content: "Opening removed entry", provenance },
      { kind: "add", entryId: "retained", content: "Opening retained entry", provenance },
    ]);
    const latest = await applyMemory(ctx.storage, agent.id, opened.revision, [
      { kind: "remove", entryId: "edited" },
      { kind: "remove", entryId: "removed" },
      { kind: "replace", entryId: "retained", content: "Current retained entry", provenance },
    ]);
    const editor = editorViews.find(({ id }) => id === "agent-memory")?.body;
    if (editor?.kind !== "controls" || !editor.onApply) throw new Error("Project memory editor is missing");
    const renderer = {
      rendererId: "agent-memory",
      resource: { ...agentRef(ctx, agent), metadata: { revision: opened.revision } },
    };
    ctx.commands.execute = async (command, input) => {
      if (command.id !== memoryApply.id) throw new Error("Unexpected command");
      return { ok: true, status: "success", value: (await memoryApply.run(ctx, input.params as never)) as never };
    };
    const values = {
      reviewedRevision: latest.revision,
      "entry:edited": "Restored draft content",
      "entry:removed": "",
      "entry:retained": "Opening retained entry",
    };
    await expect(editor.onApply(ctx, { renderer, values })).rejects.toThrow("Choose whether to restore");
    expect(await readMemory(ctx.storage, agent.id)).toEqual(latest);

    const query = await editor.query(ctx, { renderer });
    expect(query.params?.find(({ id }) => id === "deleted:edited")).toMatchObject({
      type: "selection",
      options: [expect.objectContaining({ id: "restore" }), expect.objectContaining({ id: "keep-deleted" })],
    });
    await editor.onApply(ctx, { renderer, values: { ...values, "deleted:edited": "restore" } });

    expect((await readMemory(ctx.storage, agent.id)).entries).toEqual([
      { entryId: "retained", content: "Current retained entry", provenance },
      { entryId: "edited", content: "Restored draft content", provenance },
    ]);

    const restored = await readMemory(ctx.storage, agent.id);
    await editor.onApply(ctx, {
      renderer,
      values: {
        reviewedRevision: restored.revision,
        "entry:removed": "A draft the owner chooses to drop",
        "deleted:removed": "keep-deleted",
      },
    });
    expect(await readMemory(ctx.storage, agent.id)).toEqual(restored);
  });
});

describe("persistent agent workspaces", () => {
  test("materializes each workspace from its approved revisions and only deletes the selected workspace", async () => {
    const { ctx, agent } = await fixture();
    const project = await mkdtemp(join(tmpdir(), "pst-agent-workspaces-"));
    try {
      const mount = join(project, ".pstdio", "extension-storage", ctx.extensionId);
      const instructions = join(project, "AGENTS.md");
      await writeFile(instructions, "Repository instructions\n");
      ctx.workspaces.getDefault = async () => ({ ...workspace, rootPath: project }) as never;
      ctx.extensionFiles = {
        ...ctx.extensionFiles!,
        exists: async (path) =>
          realpath(join(mount, path)).then(
            () => true,
            () => false,
          ),
        writeText: async (path, value) => {
          const target = join(mount, path);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, value);
        },
        delete: async (path) => rm(join(mount, path), { recursive: true }),
      };
      const old = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
        { kind: "add", entryId: "fact", content: "Old approved fact", provenance },
      ]);
      const current = await applyMemory(ctx.storage, agent.id, old.revision, [
        { kind: "replace", entryId: "fact", content: "Current approved fact", provenance },
      ]);
      const prepare = async (memoryRevision: string, harnessId: string) => {
        const ids = { operationId: crypto.randomUUID(), projectId: ctx.projectId, workspaceId: crypto.randomUUID() };
        const result = await agentWorkspace.create(ctx, {
          ...ids,
          params: { agentId: agent.id, identityRevision: agent.identityRevision, memoryRevision, harnessId },
        });
        if (result.executionTarget?.kind !== "local" || !result.providerRef) throw new Error("Missing local workspace");
        return { ...ids, providerRef: result.providerRef, rootPath: result.executionTarget.rootPath };
      };
      const [first, second] = await Promise.all([
        prepare(old.revision, codex.harnessId),
        prepare(current.revision, claude.harnessId),
      ]);
      expect(first.rootPath).toBe(join(await realpath(mount), "agent-workspaces", agent.id, first.workspaceId));
      expect(await readFile(join(first.rootPath, "SOUL.md"), "utf8")).toBe("Keep changes small.");
      expect(await readFile(join(first.rootPath, "MEMORY.md"), "utf8")).toBe("Old approved fact");
      expect(await readFile(join(first.rootPath, "AGENTS.md"), "utf8")).toContain("Old approved fact");
      expect(await readFile(join(second.rootPath, "AGENTS.md"), "utf8")).toContain("Current approved fact");
      expect(await readFile(join(second.rootPath, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
      expect(await agentWorkspace.resolve(ctx, first)).toMatchObject({ executionTarget: { rootPath: first.rootPath } });
      await agentWorkspace.delete?.(ctx, first);
      await expect(realpath(first.rootPath)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(join(second.rootPath, "MEMORY.md"), "utf8")).toBe("Current approved fact");
      expect(await readFile(instructions, "utf8")).toBe("Repository instructions\n");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });
});

describe("manual wakes", () => {
  test("keeps the first session snapshot and starts a fresh session with approved knowledge on a different harness", async () => {
    const { ctx, agent, submitted, provisioned, endSession } = await fixture();
    const firstMemory = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
      { kind: "add", entryId: "fact", content: "First approved fact", provenance },
    ]);
    const task = "  Review this change\r\nfrom the top.\r\n";
    const first = await wakeAgent(ctx, { agentId: agent.id, key: "first", prompt: task });
    const newMemory = await applyMemory(ctx.storage, agent.id, firstMemory.revision, [
      { kind: "replace", entryId: "fact", content: "Revised approved fact", provenance },
    ]);
    await configureAgent(ctx, {
      agentId: agent.id,
      expectedRevision: agent.configRevision,
      name: agent.name,
      workspaceId: workspace.id,
      harness: claude,
    });
    await expect(wakeAgent(ctx, { agentId: agent.id, key: "blocked", prompt: "Do another task" })).rejects.toThrow(
      "active session",
    );
    endSession();
    const second = await wakeAgent(ctx, { agentId: agent.id, key: "second", prompt: "Review the next change" });

    expect(first).toMatchObject({ status: "submitted", sessionId: "session-1", memoryRevision: firstMemory.revision });
    expect(second).toMatchObject({ status: "submitted", sessionId: "session-2", memoryRevision: newMemory.revision });
    expect((await readRun(ctx.storage, first.id)).memoryRevision).toBe(firstMemory.revision);
    expect(provisioned.map(({ params }) => params)).toEqual([
      {
        agentId: agent.id,
        identityRevision: agent.identityRevision,
        memoryRevision: firstMemory.revision,
        harnessId: codex.harnessId,
      },
      {
        agentId: agent.id,
        identityRevision: agent.identityRevision,
        memoryRevision: newMemory.revision,
        harnessId: claude.harnessId,
      },
    ]);
    expect(submitted[0]).toMatchObject({ harness: codex, workspaceId: first.workspaceId, prompt: task });
    expect(submitted[1]).toMatchObject({
      harness: claude,
      workspaceId: second.workspaceId,
      prompt: "Review the next change",
    });
    expect(first.workspaceId).not.toBe(workspace.id);
    expect(second.workspaceId).not.toBe(first.workspaceId);
    expect(submitted[1]?.originalSessionId).toBeUndefined();
  });

  test("keeps a lost submission uncertain and requires resolution before a different wake", async () => {
    const { ctx, agent, submitted, loseResponse } = await fixture();
    loseResponse();
    const request = { agentId: agent.id, key: "same", prompt: "Review this change" };
    const uncertain = await wakeAgent(ctx, request);
    expect(uncertain.status).toBe("uncertain");
    expect(await wakeAgent(ctx, request)).toEqual(uncertain);
    await expect(wakeAgent(ctx, { ...request, prompt: "Different prompt" })).rejects.toThrow("already been used");
    await expect(wakeAgent(ctx, { ...request, key: "new" })).rejects.toThrow("resolve");
    expect(submitted).toHaveLength(1);
    await expect(reconcileRun(ctx, uncertain.id, "abandon")).rejects.toThrow("may still create");
    expect((await wakeAgent(ctx, request)).status).toBe("uncertain");
    expect(submitted).toHaveLength(1);
  });

  test("rejects changing the line endings when reusing a wake key", async () => {
    const { ctx, agent, submitted } = await fixture();
    const request = { agentId: agent.id, key: "line-endings", prompt: "Task\r\nNext line\r\n" };
    const first = await wakeAgent(ctx, request);
    expect(await wakeAgent(ctx, request)).toEqual(first);
    await expect(wakeAgent(ctx, { ...request, prompt: "Task\nNext line\n" })).rejects.toThrow("different task");
    expect(submitted).toHaveLength(1);
  });

  test("cleans up an allocated agent workspace when workspace setup refuses the wake", async () => {
    const { ctx, agent, submitted } = await fixture();
    let linkedRun: string | undefined;
    let removed: string | undefined;
    ctx.workspaces.create = async (input) => {
      linkedRun = input.anchors?.[0]?.id;
      throw new Error("Workspace setup refused");
    };
    ctx.workspaces.query = async (query) => ({
      items:
        query?.anchors?.[0]?.id === linkedRun
          ? [{ id: "failed-workspace", providerId: agentWorkspaceProvider } as never]
          : [],
      nextCursor: null,
    });
    ctx.workspaces.delete = async (id) => {
      removed = id;
    };
    const result = await wakeAgent(ctx, { agentId: agent.id, key: "setup-refused", prompt: "Review" });
    expect(result).toMatchObject({ status: "refused", reason: "Workspace setup refused" });
    expect(submitted).toHaveLength(0);
    expect(removed).toBe("failed-workspace");
  });

  test("links a uniquely anchored failed session whose workspace setup never completed", async () => {
    const { ctx, agent, submitted, loseResponse } = await fixture();
    loseResponse();
    const uncertain = await wakeAgent(ctx, { agentId: agent.id, key: "failed", prompt: "Try a wake" });
    ctx.sessions.query = async ({ anchor } = {}) => {
      expect(anchor?.id).toBe(uncertain.id);
      return {
        items: [{ id: "incomplete-session", workspaceId: null, status: "failed" } as never],
        nextCursor: null,
      };
    };
    const resolution = await reconcileRun(ctx, uncertain.id, "adopt");
    expect(resolution).toMatchObject({ status: "submitted", sessionId: "incomplete-session" });
    expect(submitted).toHaveLength(1);
  });

  test("records the reason for a known pre-admission refusal and allows another wake", async () => {
    const { ctx, agent, submitted } = await fixture();
    const createSession = ctx.sessions.create;
    ctx.sessions.create = async () => {
      const error = new Error("Enable the selected harness in Extensions.");
      error.name = "SessionCreateRefused";
      throw error;
    };
    const request = { agentId: agent.id, key: "refused", prompt: "Try a wake" };
    const refused = await wakeAgent(ctx, request);
    expect(refused).toMatchObject({ status: "refused", reason: "Enable the selected harness in Extensions." });
    expect(await wakeAgent(ctx, request)).toEqual(refused);
    expect(submitted).toHaveLength(0);
    ctx.sessions.create = createSession;
    expect((await wakeAgent(ctx, { ...request, key: "new" })).status).toBe("submitted");
    expect(submitted).toHaveLength(1);
  });

  test("opens a run-history page containing more than 50 linked sessions", async () => {
    const { ctx, agent, endSession } = await fixture();
    endSession();
    for (let index = 0; index < 51; index++) {
      await wakeAgent(ctx, { agentId: agent.id, key: `run-${index}`, prompt: "Review" });
    }
    const lookedUp = new Set<string>();
    ctx.sessions.query = async ({ ids = [] } = {}) => {
      if (ids.length > 50) throw new Error("Too many selected session IDs");
      for (const id of ids) lookedUp.add(id);
      return { items: ids.map((id) => ({ id, status: "completed" }) as never), nextCursor: null };
    };
    const table = views.find(({ id }) => id === "agent-runs")?.body;
    if (table?.kind !== "dataTable") throw new Error("Run history table is missing");
    const result = await table.query(ctx, {
      renderer: { rendererId: "agent-runs", resource: agentRef(ctx, agent) },
      page: { limit: 100, offset: 0, search: "", fields: ["id", "status"] },
      filter: { conjunction: "and", rules: [] },
      sorts: [],
      settings: DEFAULT_DATA_TABLE_SETTINGS,
    });
    expect(result.rows).toHaveLength(51);
    expect(lookedUp.size).toBe(51);
  });

  test("starts a fresh wake when startup recovery has disconnected the prior session", async () => {
    const { ctx, agent, endSession } = await fixture();
    const first = await wakeAgent(ctx, { agentId: agent.id, key: "before-restart", prompt: "Review" });
    expect(first.status).toBe("submitted");
    endSession("disconnected");
    const next = await wakeAgent(ctx, { agentId: agent.id, key: "after-restart", prompt: "Review again" });
    expect(next).toMatchObject({ status: "submitted", sessionId: "session-2" });
  });

  test("shows an in-flight wake as starting in its run history", async () => {
    const { ctx, agent } = await fixture();
    const createSession = ctx.sessions.create;
    const starting = Promise.withResolvers<void>();
    const admit = Promise.withResolvers<void>();
    ctx.sessions.create = async (input) => {
      starting.resolve();
      await admit.promise;
      return createSession(input);
    };
    const pending = wakeAgent(ctx, { agentId: agent.id, key: "slow", prompt: "Review" });
    try {
      await starting.promise;
      const table = views.find(({ id }) => id === "agent-runs")?.body;
      if (table?.kind !== "dataTable") throw new Error("Run history table is missing");
      const result = await table.query(ctx, {
        renderer: { rendererId: "agent-runs", resource: agentRef(ctx, agent) },
        page: { limit: 50, offset: 0, search: "", fields: ["id", "status"] },
        filter: { conjunction: "and", rules: [] },
        sorts: [],
        settings: DEFAULT_DATA_TABLE_SETTINGS,
      });
      const row = result.rows[0]!;
      expect((await readRun(ctx.storage, row.id)).status).toBe("submitting");
      expect(row.values).toMatchObject({ status: "Starting session" });
    } finally {
      admit.resolve();
      await pending;
    }
  });
});

describe("wake recovery across workers", () => {
  test("a reloaded worker cannot abandon a wake while the host may still admit it", async () => {
    const { ctx, agent, submitted } = await fixture();
    const entering = Promise.withResolvers<string>();
    const admit = Promise.withResolvers<void>();
    const createSession = ctx.sessions.create;
    ctx.sessions.create = async (input) => {
      const run = input.anchors?.find(({ type }) => type === "persistent-agent-run");
      if (!run) throw new Error("Wake omitted its run anchor");
      entering.resolve(run.id);
      await admit.promise;
      return createSession(input);
    };

    const pending = wakeAgent(ctx, { agentId: agent.id, key: "first-worker", prompt: "Review" });
    try {
      const id = await entering.promise;
      const reloaded: typeof import("./runs") = await import(`./runs.ts?worker=${crypto.randomUUID()}`);
      expect((await reloaded.readRun(ctx.storage, id)).status).toBe("uncertain");
      await expect(reloaded.reconcileRun(ctx, id, "abandon")).rejects.toThrow("may still create");
      await expect(
        reloaded.wakeAgent(ctx, { agentId: agent.id, key: "second-worker", prompt: "Review again" }),
      ).rejects.toThrow("resolve");
    } finally {
      admit.resolve();
      await pending;
    }
    expect(submitted).toHaveLength(1);
  });

  test("abandoning an unsubmitted reservation fences the original worker before it enters the host", async () => {
    const { ctx, agent, submitted } = await fixture();
    const dispatching = Promise.withResolvers<string>();
    const unblock = Promise.withResolvers<void>();
    const commitIfCurrent = ctx.storage.records.commitIfCurrent;
    ctx.storage.records.commitIfCurrent = async (group) => {
      const transition = group.edits.find((edit) => edit.set?.["/submissionStarted"] === true);
      if (transition) {
        const run = await ctx.storage.records.read(transition.recordId);
        dispatching.resolve((run.value as { id: string }).id);
        await unblock.promise;
      }
      return commitIfCurrent(group);
    };
    const pending = wakeAgent(ctx, { agentId: agent.id, key: "reserved", prompt: "Review" });
    try {
      const id = await dispatching.promise;
      const reloaded: typeof import("./runs") = await import(`./runs.ts?worker=${crypto.randomUUID()}`);
      expect((await reloaded.reconcileRun(ctx, id, "abandon")).status).toBe("abandoned");
    } finally {
      unblock.resolve();
      expect((await pending).status).toBe("abandoned");
    }
    expect(submitted).toHaveLength(0);
    expect((await wakeAgent(ctx, { agentId: agent.id, key: "new", prompt: "Review" })).status).toBe("submitted");
  });

  test("a recovery decision cannot abandon a wake that began while it checked for sessions", async () => {
    const { ctx, agent, submitted } = await fixture();
    const reserved = Promise.withResolvers<string>();
    const begin = Promise.withResolvers<void>();
    const finding = Promise.withResolvers<void>();
    const checked = Promise.withResolvers<void>();
    const entering = Promise.withResolvers<void>();
    const admit = Promise.withResolvers<void>();
    const createSession = ctx.sessions.create;
    ctx.events.emit = async () => {
      const results = await ctx.storage.records.query({ index: "agent-runs", fields: ["id"] });
      reserved.resolve(String(results.records[0]?.fields.id));
      await begin.promise;
      return { delivered: 1 };
    };
    ctx.sessions.query = async () => {
      finding.resolve();
      await checked.promise;
      return { items: [], nextCursor: null };
    };
    ctx.sessions.create = async (input) => {
      entering.resolve();
      await admit.promise;
      return createSession(input);
    };

    const pending = wakeAgent(ctx, { agentId: agent.id, key: "before-lookup", prompt: "Review" });
    try {
      const id = await reserved.promise;
      const reloaded: typeof import("./runs") = await import(`./runs.ts?worker=${crypto.randomUUID()}`);
      const recovery = reloaded.reconcileRun(ctx, id, "abandon");
      await finding.promise;
      begin.resolve();
      await entering.promise;
      checked.resolve();
      await expect(recovery).rejects.toThrow("saved revision changed");
      expect((await reloaded.readRun(ctx.storage, id)).status).toBe("uncertain");
    } finally {
      begin.resolve();
      checked.resolve();
      admit.resolve();
      await pending;
    }
    expect(submitted).toHaveLength(1);
  });
});

describe("run history updates", () => {
  test("refreshes open run history before entering the host session call", async () => {
    const { ctx, agent } = await fixture();
    const displayed: string[] = [];
    const table = views.find(({ id }) => id === "agent-runs")?.body;
    if (table?.kind !== "dataTable") throw new Error("Run history table is missing");
    ctx.events.emit = async () => {
      const result = await table.query(ctx, {
        renderer: { rendererId: "agent-runs", resource: agentRef(ctx, agent) },
        page: { limit: 50, offset: 0, search: "", fields: ["id", "status"] },
        filter: { conjunction: "and", rules: [] },
        sorts: [],
        settings: DEFAULT_DATA_TABLE_SETTINGS,
      });
      displayed.push(String((result.rows[0]?.values as Record<string, unknown> | undefined)?.status));
      return { delivered: 1 };
    };
    const createSession = ctx.sessions.create;
    const whenSubmitting: string[][] = [];
    ctx.sessions.create = async (input) => {
      whenSubmitting.push([...displayed]);
      return createSession(input);
    };
    const result = await wake.run(ctx, { agentId: agent.id, key: "notification", prompt: "Review" });
    expect(result.status).toBe("submitted");
    expect(whenSubmitting).toEqual([["Starting session"]]);
    expect(displayed).toHaveLength(2);
  });
});
