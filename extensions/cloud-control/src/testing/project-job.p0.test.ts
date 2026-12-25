import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localProcess } from "./process-fixture";
import { projectJob } from "./project-job";

const limits = { maxCpu: 4, maxMemoryGiB: 8, maxDiskGiB: 32 };
const templates = {
  tests: { name: "docs-check", cpu: "1", memory: "1Gi", diskGiB: 2 },
  preview: { name: "docs-site", cpu: "500m", memory: "512Mi", diskGiB: 2, port: 4321 },
};
test("project commands and selected templates come from the requested revision", async () => {
  const root = await mkdtemp(join(tmpdir(), "project-template-"));
  const git = (...args: string[]) => {
    const r = Bun.spawnSync(["git", "-C", root, ...args]);
    expect(r.exitCode).toBe(0);
  };
  try {
    git("init", "-q");
    const file = join(root, ".pstdio/cloud.json");
    await Bun.write(
      file,
      JSON.stringify({
        tests: { ...templates.tests, command: "make check" },
        preview: { ...templates.preview, command: "make serve" },
      }),
    );
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-qm", "project");
    await Bun.write(file, JSON.stringify({ tests: { ...templates.tests, command: "make changed" } }));
    expect(await projectJob(localProcess, root, "HEAD", "preview", limits)).toMatchObject({
      command: "make serve",
      template: templates.preview,
    });
    expect((await projectJob(localProcess, root, undefined, "tests", limits)).command).toBe("make changed");
    await expect(projectJob(localProcess, root, "HEAD", "tests", { ...limits, maxDiskGiB: 1 })).rejects.toThrow(
      "limits",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

import { makeCommandContext } from "@pstdio/sdk/testing";
import { runDeps } from "./context";
import { cleanupRunEnvironment, hasEnvironmentCleanup } from "./environment-cleanup";
import { activeRun, workspaceProjectKey } from "./environments";
import { createRunStorage } from "./run-storage-fixture";
import { cancelRun, checkRun, startRun } from "./runs";
import { recoverWorkspaceCreations } from "./workspace-creation";

for (const scenario of ["tests", "preview", "interrupted", "denied"] as const)
  test(`signed-in workspace lifecycle: ${scenario}`, async () => {
    const kind = scenario === "preview" ? "preview" : "tests";
    const root = await mkdtemp(join(tmpdir(), "project-run-"));
    const ctx = makeCommandContext({ storage: createRunStorage(), projectId: "my-project", params: {} });
    const id = crypto.randomUUID();
    let runId = "",
      state = "ready",
      uploaded = false,
      valid = false;
    let reason: string | null = null;
    let stops = 0;
    const purpose = kind === "preview" ? "pstdio-preview" : "remote-testing";
    const command = kind === "preview" ? "make serve" : "make test";
    const template = templates[kind];
    ctx.settings.all = async () => ({});
    ctx.account.workspaceSession = async () => ({
      managerOrigin: "https://cloud.example.test",
      accountId: "user",
      deviceId: "device",
      generation: "a".repeat(43),
    });
    ctx.account.workspaceRequest = async (input) => {
      if (input.path === "/v1/workspaces/jobs") {
        if (input.method === "GET") return { status: 200, body: { available: true, limits, preview: true } };
        expect(uploaded).toBe(true);
        runId = input.idempotencyKey!;
        expect(input.body).toMatchObject({
          kind,
          command,
          runId,
          projectId: "my-project",
          template,
        });
      } else if (input.path === `/v1/workspaces/${id}/cancel`) {
        state = scenario === "denied" && ++stops === 1 ? "queued" : "canceled";
      } else if (input.path.startsWith("/v1/workspaces?"))
        return {
          status: 200,
          body: {
            items: [
              {
                id,
                state,
                external_id: `${purpose}-${runId}`,
                metadata: { purpose, [workspaceProjectKey]: "my-project" },
              },
            ],
            next_cursor: null,
          },
        };
      else expect(input.path).toBe(`/v1/workspaces/${id}`);
      return {
        status: 200,
        body: {
          id,
          external_id: `${purpose}-${runId}`,
          state,
          reason_code: reason,
          metadata: { purpose, [workspaceProjectKey]: "my-project" },
        },
      };
    };
    try {
      await Bun.write(join(root, ".pstdio/cloud.json"), JSON.stringify({ [kind]: { command, ...template } }));
      for (const args of [
        ["init", "-q"],
        ["add", "."],
        ["-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-qm", "project"],
      ])
        await localProcess.runOrThrow({ command: ["git", "-C", root, ...args] });
      const deps = await runDeps(ctx, { recover: false });
      deps.process = localProcess;
      deps.storage.upload = async (object, source) => {
        uploaded = object.startsWith("sources/") && source.size > 0;
      };
      deps.storage.download = async (object) =>
        new TextEncoder().encode(
          object.startsWith("logs/")
            ? "all green"
            : JSON.stringify({ runId: valid ? runId : "other", exitCode: 0, timedOut: false, durationMs: 150 }),
        );
      deps.saveLog = async () => "/local/check.log";
      if (scenario === "interrupted") {
        const commit = deps.store.records.commit;
        deps.store.records.commit = async (group) => {
          if (group.edits.some((edit) => edit.kind === "runs")) throw new Error("storage interrupted");
          return commit(group);
        };
        await expect(startRun(deps, { kind, root, ref: "HEAD" })).rejects.toThrow("storage interrupted");
        expect(await recoverWorkspaceCreations(ctx)).toBe(true);
        expect(state).toBe("canceled");
        expect(await activeRun(deps.store, id)).toBeFalsy();
        return;
      }
      const { record } = await startRun(deps, { kind, root, ref: "HEAD" });
      if (scenario === "denied") {
        state = "queued";
        reason = "admission_policy_global_capacity";
        expect(await checkRun(deps, record)).toBeNull();
        expect(await activeRun(deps.store, id)).toBe(runId);
        reason = "admission_denied";
        const cleanup = { environmentId: id, runId, stop: true };
        deps.cleanupEnvironment = async () => {
          throw new Error("queue unavailable");
        };
        const summary = await checkRun(deps, record);
        expect(summary).toMatchObject({ status: "error", error: expect.stringContaining("admission") });
        expect(await hasEnvironmentCleanup(deps.store, cleanup)).toBe(true);
        expect(await activeRun(deps.store, id)).toBe(runId);
        expect(await cleanupRunEnvironment(deps, cleanup)).toMatchObject({ stopped: false, deferred: true });
        expect(await activeRun(deps.store, id)).toBe(runId);
        expect(await hasEnvironmentCleanup(deps.store, cleanup)).toBe(true);
        await cleanupRunEnvironment(deps, cleanup);
        expect(state).toBe("canceled");
        expect(await activeRun(deps.store, id)).toBeFalsy();
        expect(await checkRun(deps, record)).toEqual(summary);
        return;
      }
      expect(await checkRun(deps, record)).toBeNull();
      if (kind === "preview") {
        expect(await cancelRun(deps, record)).toBe(true);
        expect((await checkRun(deps, record))?.status).toBe("canceled");
      } else {
        state = "succeeded";
        await expect(checkRun(deps, record)).rejects.toThrow("Invalid workspace result");
        valid = true;
        expect(await checkRun(deps, record)).toMatchObject({
          status: "passed",
          tail: "all green",
          logPath: "/local/check.log",
          exitCode: 0,
        });
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
