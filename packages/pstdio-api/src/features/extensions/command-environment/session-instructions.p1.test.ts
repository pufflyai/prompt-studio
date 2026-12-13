import { expect, mock, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { HarnessStartInput } from "pstdio-api-contracts";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { invokeSessionHarnessOperation } from "../../sessions/session-harness-commands";
import { createSessionInstructionFiles } from "../../sessions/session-instruction-files";
import { createSessionsApi } from "./sessions";

test("durable concurrent wakes bind separate instruction files outside the shared worktree and save verbatim tasks", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pst-agent-instructions-"));
  const repo = join(temp, "original-project");
  const cwd = join(repo, "nested");
  await mkdir(join(repo, ".git"), { recursive: true });
  await mkdir(cwd);
  const originalRoot = "# Original repo rules\r\n";
  const originalNested = "# Original nested rules\n";
  await writeFile(join(repo, "AGENTS.md"), originalRoot);
  await writeFile(join(cwd, "AGENTS.md"), originalNested);
  const tasks = ["  Task A\r\nwith indentation.  ", "\nTask B e\u0301xample.\r\n  "];
  const started = tasks.map(() => Promise.withResolvers<HarnessStartInput>());
  const finished = Promise.withResolvers<void>();
  let canLoadInstructions = true;
  const prepareOperation = mock(() => ({
    execution: "exclusive" as const,
    invoke: async () => ({ kind: "completed" as const }),
  }));
  const harness = createTestHarnessRecord("instructions", {
    provider: {
      capabilities: () => (canLoadInstructions ? ["SessionInstructionFile"] : []),
      prepareOperation,
      start: (_ctx, input) => {
        const index = tasks.indexOf(input.prompt);
        if (index < 0) throw new Error("The wake task was changed.");
        input.events.push({
          op: "add",
          path: "/messages/0",
          value: { id: `user-${index}`, role: "user", parts: [{ type: "text", text: input.prompt }] },
        });
        started[index]!.resolve(input);
        return {
          agentSessionId: `native-${index}`,
          done: finished.promise.then(() => ({ status: "completed" as const })),
          stop: () => finished.resolve(),
        };
      },
    },
  });
  const app = await createTestApp({
    storageRoot: join(temp, "host-state"),
    harnessRegistry: createTestHarnessRegistry([harness, createTestHarnessRecord("unsupported")]),
  });
  try {
    const project = await app.deps.projectService.create({ name: "Synthetic concurrent tasks" });
    const workspace = await app.deps.workspaceService.ensureDefault({
      project_id: project.id,
      root_path: cwd,
      name: "Nested fixture",
    });
    const owner = { workbenchId: project.id, extensionId: "pstdio.test" };
    const api = createSessionsApi(app.deps, {
      projectId: project.id,
      project: { ...project, shorthand: "S" },
      extensionId: owner.extensionId,
    });
    const approvals = ["Instructions A\nMemory A\n", "Instructions B\nMemory B\n"];
    const submitted = ({ index, harnessId }: { index: number; harnessId: string }) => ({
      key: `wake-${index}-${harnessId}`,
      prompt: tasks[index]!,
      target: {
        kind: "new" as const,
        title: "Agent test",
        workspaceId: workspace.id,
        harness: { harnessId },
        instructions: approvals[index]!,
      },
    });
    const unsupported = submitted({ index: 0, harnessId: testHarnessId("unsupported") });
    await expectRejection(api.submissions.submit(unsupported)).toThrow("cannot discover a session-scoped AGENTS.md");
    expect(await api.submissions.get({ key: unsupported.key })).toBeNull();

    const receipts = await Promise.all(
      tasks.map((_task, index) =>
        api.submissions.submit(submitted({ index, harnessId: testHarnessId("instructions") })),
      ),
    );
    const inputs = await Promise.all(started.map(({ promise }) => promise));
    const first = submitted({ index: 0, harnessId: testHarnessId("instructions") });
    expect((await api.submissions.submit(first)).sessionId).toBe(receipts[0]!.sessionId);
    await expectRejection(
      api.submissions.submit({ ...first, target: { ...first.target, instructions: "Changed approval" } }),
    ).toThrow("idempotency_conflict");
    expect(new Set(receipts.map(({ sessionId }) => sessionId)).size).toBe(2);
    expect(new Set(inputs.map(({ instructionsPath }) => instructionsPath)).size).toBe(2);
    for (const [index, input] of inputs.entries()) {
      expect(input.cwd).toBe(cwd);
      expect(input.prompt).toBe(tasks[index]);
      expect(basename(input.instructionsPath!)).toBe("AGENTS.md");
      expect(input.instructionsPath).toStartWith(await realpath(join(temp, "host-state", "session-instructions")));
      expect(await readFile(input.instructionsPath!, "utf8")).toBe(approvals[index]!);
      const conversation = await api.getConversation(receipts[index]!.sessionId);
      expect(conversation.messages.find(({ role }) => role === "user")?.parts).toEqual([
        { type: "text", text: tasks[index] },
      ]);
    }
    expect(await readFile(join(repo, "AGENTS.md"), "utf8")).toBe(originalRoot);
    expect(await readFile(join(cwd, "AGENTS.md"), "utf8")).toBe(originalNested);
    expect((await readdir(repo, { recursive: true })).filter((name) => name.endsWith("AGENTS.md")).sort()).toEqual([
      "AGENTS.md",
      join("nested", "AGENTS.md"),
    ]);

    const activeId = receipts[0]!.sessionId;
    const incompatible = await app.app.request(`/v1/sessions/${activeId}/follow-up`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ agent: testHarnessId("unsupported"), prompt: "Continue the same work" }),
    });
    expect(incompatible.status).toBe(400);
    expect(await app.deps.sessionService.get(activeId)).toMatchObject({
      agent: testHarnessId("instructions"),
      agent_session_id: "native-0",
    });
    expect(await app.deps.sessionQueueEntriesService.listPendingBySession(activeId)).toEqual([]);

    canLoadInstructions = false;
    await expectRejection(
      invokeSessionHarnessOperation(app.deps, activeId, { kind: "command", text: "/compact" }),
    ).toThrow("cannot load this session's saved instructions");
    expect(prepareOperation).not.toHaveBeenCalled();

    const disposable = (await app.deps.sessionQueueEntriesService.getSessionInstruction(receipts[0]!.sessionId))!.asset;
    const retained = (await app.deps.sessionQueueEntriesService.getSessionInstruction(receipts[1]!.sessionId))!.asset;
    const duplicate = await app.deps.assetTransferService.stage(
      owner,
      "published-ordinary-asset",
      new Blob([approvals[1]!], { type: "text/markdown" }),
    );
    expect(duplicate).toEqual(retained);
    const unrelated = { workbenchId: project.id, extensionId: "pstdio.unrelated" };
    const immutable = await app.deps.assetTransferService.stage(unrelated, "unrelated", new Blob(["Stored asset"]));
    finished.resolve();
    await Promise.all(receipts.map(({ sessionId }) => app.deps.sessionService.store.get(sessionId)?.session?.done));
    const deleteProject = spyOn(app.deps.projectService, "delete").mockRejectedValueOnce(
      new Error("Database removal failed"),
    );
    try {
      const refused = await app.app.request(`/v1/projects/${project.id}`, { method: "DELETE" });
      expect(refused.status).toBe(500);
      expect(await app.deps.sessionQueueEntriesService.getSessionInstruction(receipts[0]!.sessionId)).not.toBeNull();
      await app.deps.assetTransferService.recoverProjectInstructionRemovals();
      expect(await new Response(await app.deps.assetTransferService.read(owner, disposable)).text()).toBe(
        approvals[0]!,
      );
    } finally {
      deleteProject.mockRestore();
    }
    const removed = await app.app.request(`/v1/projects/${project.id}`, { method: "DELETE" });
    expect(removed.status).toBe(204);
    for (const { instructionsPath } of inputs) {
      expect(await Bun.file(instructionsPath!).exists()).toBe(false);
    }
    await expect(app.deps.assetTransferService.read(owner, disposable)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await new Response(await app.deps.assetTransferService.read(owner, duplicate)).text()).toBe(approvals[1]!);
    expect(await new Response(await app.deps.assetTransferService.read(unrelated, immutable)).text()).toBe(
      "Stored asset",
    );
    expect(await readFile(join(repo, "AGENTS.md"))).toEqual(Buffer.from(originalRoot));
    expect(await readFile(join(cwd, "AGENTS.md"))).toEqual(Buffer.from(originalNested));
  } finally {
    finished.resolve();
    await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});

test("refuses generated context inside the project even when the wake targets a separate workspace", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pst-agent-project-boundary-"));
  const home = join(temp, "project");
  const alternate = join(temp, "separate-workspace");
  const store = join(home, "host-state");
  await Promise.all([mkdir(home), mkdir(alternate)]);
  const harness = createTestHarnessRecord("instructions", {
    provider: { capabilities: () => ["SessionInstructionFile"] },
  });
  const app = await createTestApp({ storageRoot: store, harnessRegistry: createTestHarnessRegistry([harness]) });
  try {
    const project = await app.deps.projectService.create({ name: "Separate workspace" });
    await app.deps.workspaceService.ensureDefault({ project_id: project.id, root_path: home, name: "Shared root" });
    const target = await app.deps.workspaceService.createStandalone({ project_id: project.id, root_path: alternate });
    const api = createSessionsApi(app.deps, {
      projectId: project.id,
      project: { ...project, shorthand: "S" },
      extensionId: "pstdio.test",
    });
    const key = "separate-workspace";
    await expectRejection(
      api.submissions.submit({
        key,
        prompt: "Verbatim",
        target: {
          kind: "new",
          title: "Test boundary",
          workspaceId: target.id,
          harness: { harnessId: testHarnessId("instructions") },
          instructions: "Approved marker",
        },
      }),
    ).toThrow("outside the shared project tree");
    expect(await api.submissions.get({ key })).toBeNull();
    expect(await readdir(store)).not.toContain("session-instructions");
    expect(await readdir(store)).not.toContain("asset-bytes");
  } finally {
    await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});

test("rejects enclosing Git roots and asset storage aliases that resolve into the project", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pst-agent-nested-boundary-"));
  const outer = join(temp, "outer");
  const cwd = join(outer, "nested");
  const store = join(temp, "host-state");
  await mkdir(join(outer, ".git"), { recursive: true });
  await mkdir(join(cwd, ".git"), { recursive: true });
  const app = await createTestApp({ storageRoot: store });
  try {
    const project = await app.deps.projectService.create({ name: "Nested Git root" });
    await app.deps.workspaceService.ensureDefault({ project_id: project.id, root_path: cwd, name: "Nested root" });
    const owner = { workbenchId: project.id, extensionId: "pstdio.test" };
    const unsafe = createSessionInstructionFiles(
      join(outer, "generated"),
      app.deps.assetTransferService,
      app.deps.workspaceService.getDefault,
    );
    await expectRejection(unsafe.stage(owner, cwd, "Approved marker")).toThrow("outside the shared project tree");

    const unrelated = join(temp, "unrelated");
    const destination = join(unrelated, "alias-target");
    await mkdir(destination, { recursive: true });
    await mkdir(join(unrelated, ".pstdio"));
    await writeFile(join(unrelated, ".pstdio", "config.json"), JSON.stringify({ project_id: "other-project" }));
    await symlink(destination, join(store, "asset-bytes"), "junction");
    await expectRejection(app.deps.sessionInstructionFiles.stage(owner, cwd, "Approved marker")).toThrow(
      "outside the shared project tree",
    );
    expect(await readdir(destination)).toEqual([]);
    expect(await readdir(outer)).not.toContain("generated");
  } finally {
    await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});

test("purging staged instructions before admission refuses the session without saving a receipt", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pst-agent-instruction-purge-"));
  const cwd = join(temp, "workspace");
  await mkdir(cwd);
  const harness = createTestHarnessRecord("instructions", {
    provider: { capabilities: () => ["SessionInstructionFile"] },
  });
  const app = await createTestApp({
    storageRoot: join(temp, "host-state"),
    harnessRegistry: createTestHarnessRegistry([harness]),
  });
  const { sessionInstructionFiles, assetTransferService } = app.deps;
  const stage = sessionInstructionFiles.stage;
  const retire = spyOn(sessionInstructionFiles, "stage").mockImplementation(async (...args) => {
    const asset = await stage(...args);
    await assetTransferService.purgeOwner(args[0], async () => true);
    return asset;
  });
  try {
    const project = await app.deps.projectService.create({ name: "Asset purge" });
    const workspace = await app.deps.workspaceService.ensureDefault({
      project_id: project.id,
      root_path: cwd,
      name: "Workspace",
    });
    const api = createSessionsApi(app.deps, {
      projectId: project.id,
      project: { ...project, shorthand: "P" },
      extensionId: "pstdio.test",
    });
    const key = "purged-instructions";
    await expectRejection(
      api.submissions.submit({
        key,
        prompt: "Task",
        target: {
          kind: "new",
          title: "Refused session",
          workspaceId: workspace.id,
          harness: { harnessId: testHarnessId("instructions") },
          instructions: "Approved marker",
        },
      }),
    ).toThrow();
    expect(retire).toHaveBeenCalledTimes(1);
    expect(await api.submissions.get({ key })).toBeNull();
    expect(await app.deps.sessionService.list(project.id)).toEqual([]);
  } finally {
    retire.mockRestore();
    await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});
