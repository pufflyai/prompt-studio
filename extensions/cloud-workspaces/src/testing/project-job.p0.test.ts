import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localProcess } from "./process-fixture";
import { projectJob } from "./project-job";

const templates = [
  { name: "docs-check", kind: "tests" as const, version: "1.2.0" },
  { name: "docs-site", kind: "preview" as const, version: "1.2.1" },
];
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
        tests: { name: "docs-check", command: "make check" },
        preview: { name: "docs-site", command: "make serve" },
      }),
    );
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-qm", "project");
    await Bun.write(file, JSON.stringify({ tests: { name: "docs-check", command: "make changed" } }));
    expect(await projectJob(localProcess, root, "HEAD", "preview", templates)).toEqual({
      command: "make serve",
      template: { name: "docs-site", version: "1.2.1" },
    });
    expect((await projectJob(localProcess, root, undefined, "tests", templates)).command).toBe("make changed");
    await expect(projectJob(localProcess, root, "HEAD", "tests", templates.slice(1))).rejects.toThrow("docs-check");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

import { makeCommandContext } from "@pstdio/sdk/testing";
import { runDeps } from "./context";
import { activeRun, workspaceProjectKey } from "./environments";
import { createRunStorage } from "./run-storage-fixture";
import { cancelRun, checkRun, startRun } from "./runs";
import { recoverWorkspaceCreations } from "./workspace-creation";

for (const scenario of ["tests", "preview", "interrupted"] as const)
  test(`signed-in workspace lifecycle: ${scenario}`, async () => {
    const kind = scenario === "interrupted" ? "tests" : scenario;
    const root = await mkdtemp(join(tmpdir(), "project-run-"));
    const ctx = makeCommandContext({ storage: createRunStorage(), projectId: "my-project", params: {} });
    const id = crypto.randomUUID();
    let runId = "",
      state = "ready",
      uploaded = false,
      valid = false;
    const purpose = kind === "preview" ? "pstdio-preview" : "remote-testing";
    const command = kind === "preview" ? "make serve" : "make test";
    const template = templates.find((t) => t.kind === kind)!;
    ctx.settings.all = async () => ({});
    ctx.account.workspaceSession = async () => ({
      managerOrigin: "https://cloud.example.test",
      accountId: "user",
      deviceId: "device",
      generation: "a".repeat(43),
    });
    ctx.account.workspaceRequest = async (input) => {
      if (input.path === "/v1/workspaces/jobs") {
        if (input.method === "GET") return { status: 200, body: { available: true, templates } };
        expect(uploaded).toBe(true);
        runId = input.idempotencyKey!;
        expect(input.body).toMatchObject({
          kind,
          command,
          runId,
          projectId: "my-project",
          template: { name: template.name, version: template.version },
        });
      } else if (input.path === `/v1/workspaces/${id}/cancel`) state = "canceled";
      else if (input.path.startsWith("/v1/workspaces?"))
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
          metadata: { purpose, [workspaceProjectKey]: "my-project" },
        },
      };
    };
    try {
      await Bun.write(join(root, ".pstdio/cloud.json"), JSON.stringify({ [kind]: { command, name: template.name } }));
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
        const set = deps.store.set.bind(deps.store);
        deps.store.set = async (key, value) => {
          if (key.startsWith("run:")) throw new Error("storage interrupted");
          return set(key, value);
        };
        await expect(startRun(deps, { kind, root, ref: "HEAD" })).rejects.toThrow("storage interrupted");
        expect(await recoverWorkspaceCreations(ctx)).toBe(true);
        expect(state).toBe("canceled");
        expect(await activeRun(deps.store, id)).toBeFalsy();
        return;
      }
      const { record } = await startRun(deps, { kind, root, ref: "HEAD" });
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
