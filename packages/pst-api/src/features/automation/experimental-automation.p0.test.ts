import { describe, expect, test } from "bun:test";
import { normalizeExtensionSources } from "pst-extensions";
import { EventBus } from "../sync/event-bus";
import { createAutomationService } from "./automation-service";

const commandId = "example.tool.command.create";
const backend = () => {
  return {
    getExtensionPrincipal: async () => ({ id: "extension:example.tool", disabled_at: null }),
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
  eventBus: new EventBus(),
  workspaceService: { getDefault: async () => null },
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
const owner = { projectId: "project-a", extensionId: "example.tool" };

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
      const request = {
        ...owner,
        key: "same-effect",
        commandId,
        input: { params: { count: 1 } },
        notBefore: new Date(Date.now() + 3_600_000).toISOString(),
      };
      const admitted = await first.enqueueForExtension(request);
      expect((await first.enqueueForExtension(request)).id).toBe(admitted.id);
      await expect(first.enqueueForExtension({ ...request, input: { params: { count: 2 } } })).rejects.toMatchObject({
        status: 409,
        code: "idempotency_conflict",
      });
      expect(await first.recoverQueuedRuns()).toBe(0);
      expect(await first.recoverInterruptedRuns()).toBe(0);
      await first.close();
      expect(await first.getForExtension(owner, admitted.id)).toMatchObject({ status: "cancelled" });
      await expect(first.enqueueForExtension(request)).rejects.toMatchObject({
        status: 409,
        code: "automation_host_stopping",
      });
      expect(await second.getForExtension(owner, admitted.id)).toBeUndefined();
      await expect(second.cancelForExtension(owner, admitted.id)).rejects.toMatchObject({
        status: 404,
        code: "run_unknown",
      });
      expect((await second.enqueueForExtension(request)).id).toBe(admitted.id);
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
      const run = await service.enqueueForExtension({
        ...owner,
        key: "effect",
        commandId,
        input: { params: { count: 1 } },
      });
      await whenStarted;
      expect(execution?.runId).toBe(run.id);
      await service.close();
      expect(execution?.signal?.aborted).toBe(true);
      expect(await service.getForExtension(owner, run.id)).toMatchObject({ status: "cancelled" });
    } finally {
      await service.close();
    }
  });
});
