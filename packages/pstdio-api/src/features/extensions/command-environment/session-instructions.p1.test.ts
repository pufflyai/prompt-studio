import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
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
  const harness = createTestHarnessRecord("instructions", {
    provider: {
      capabilities: () => ["SessionInstructionFile"],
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
    const refs = await Promise.all(
      approvals.map((text) =>
        app.deps.assetTransferService.stage(owner, crypto.randomUUID(), new Blob([text], { type: "text/markdown" })),
      ),
    );
    const submitted = ({ index, harnessId }: { index: number; harnessId: string }) => ({
      key: `wake-${index}-${harnessId}`,
      prompt: tasks[index]!,
      target: {
        kind: "new" as const,
        title: "Agent test",
        workspaceId: workspace.id,
        harness: { harnessId },
        instructions: refs[index]!,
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
      "nested/AGENTS.md",
    ]);

    const unsafe = createSessionInstructionFiles(join(repo, "host-state"), app.deps.assetTransferService);
    await expect(unsafe.assertOutsideWorkspace(cwd)).rejects.toThrow("outside the shared project tree");
  } finally {
    finished.resolve();
    await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});
