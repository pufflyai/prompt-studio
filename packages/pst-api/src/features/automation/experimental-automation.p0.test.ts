import { describe, expect, test } from "bun:test";
import { normalizeExtensionSources } from "pstdio-extensions";
import { createAutomationService } from "./automation-service";

const commandId = "example.tool.command.create";
const backend = () => {
  let token: Record<string, unknown> | null = null;
  return {
    createToken: async (input: Record<string, unknown>) => {
      token = {
        principal: { id: `token:${input.tokenId}`, name: input.name, disabled_at: null },
        token: {
          id: input.tokenId,
          project_id: input.projectId,
          command_scopes_json: input.commandScopes,
          token_digest: input.tokenDigest,
          token_prefix: input.tokenPrefix,
          expires_at: input.expiresAt,
          revoked_at: null,
          last_used_at: null,
          created_at: new Date().toISOString(),
        },
      };
      return token;
    },
    getToken: async () => token,
    markTokenUsed: async () => {},
    listQueuedRuns: async () => {
      throw new Error("Persistent automation runs must not be read");
    },
    recoverInterruptedRuns: async () => {
      throw new Error("Persistent automation runs must not recover");
    },
    createRun: async () => {
      throw new Error("Automation runs must not be persisted");
    },
  };
};
const commandDeps = () => ({
  extensionRuntimeCatalog: {
    get: async () => ({
      runtime: {
        ...normalizeExtensionSources([]),
        commands: [
          {
            id: commandId,
            extensionId: "example.tool",
            automation: true,
            params: { count: { type: "number", required: true } },
          },
        ],
      },
    }),
  },
});
const issue = (service: ReturnType<typeof createAutomationService>) =>
  service.issueToken({ name: "caller", projectId: "project-a", commandScopes: [commandId], expiresInSeconds: 3600 });

describe("experimental automation lifecycle", () => {
  test("keeps in-process idempotency, cancels queued work and returns run_unknown after restart", async () => {
    const storage = backend();
    const make = () =>
      createAutomationService({
        automationDBService: storage as never,
        getCommandDeps: () => commandDeps() as never,
        experimental: true,
      });
    const first = make();
    const second = make();
    try {
      const { token } = await issue(first);
      const request = {
        rawToken: token,
        projectId: "project-a",
        idempotencyKey: "same-effect",
        body: { commandId, input: { params: { count: 1 } }, notBefore: new Date(Date.now() + 3_600_000).toISOString() },
      };
      const admitted = await first.createRun(request);
      expect((await first.createRun(request)).id).toBe(admitted.id);
      await expect(
        first.createRun({ ...request, body: { ...request.body, input: { params: { count: 2 } } } }),
      ).rejects.toMatchObject({ status: 409, code: "idempotency_conflict" });
      expect(await first.recoverQueuedRuns()).toBe(0);
      expect(await first.recoverInterruptedRuns()).toBe(0);
      await first.close();
      expect(await first.getRun(token, "project-a", admitted.id)).toMatchObject({ status: "cancelled" });
      await expect(first.createRun(request)).rejects.toMatchObject({ status: 409, code: "automation_host_stopping" });
      await expect(second.getRun(token, "project-a", admitted.id)).rejects.toMatchObject({
        status: 404,
        code: "run_unknown",
      });
      await expect(second.listRunEvents(token, "project-a", admitted.id, 0)).rejects.toMatchObject({
        status: 404,
        code: "run_unknown",
      });
      expect((await second.createRun(request)).id).toBe(admitted.id);
    } finally {
      await first.close();
      await second.close();
    }
  });

  test("passes the admitted run identity to execution and aborts active commands on shutdown", async () => {
    let execution: { signal?: AbortSignal; runId?: string } | undefined;
    let started!: () => void;
    const whenStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const service = createAutomationService({
      automationDBService: backend() as never,
      getCommandDeps: () => commandDeps() as never,
      experimental: true,
      executeCommand: async (_deps, input) => {
        execution = input;
        started();
        await new Promise<void>((resolve) => input.signal!.addEventListener("abort", () => resolve(), { once: true }));
        return { outcome: { ok: false, status: "error", reason: "cancelled" } } as never;
      },
    });
    try {
      const { token } = await issue(service);
      const run = await service.createRun({
        rawToken: token,
        projectId: "project-a",
        idempotencyKey: "effect",
        body: { commandId, input: { params: { count: 1 } } },
      });
      await whenStarted;
      expect(execution?.runId).toBe(run.id);
      await service.close();
      expect(execution?.signal?.aborted).toBe(true);
      expect(await service.getRun(token, "project-a", run.id)).toMatchObject({ status: "cancelled" });
    } finally {
      await service.close();
    }
  });
});
