import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { evaluateCheck } from "./routine-check";
import { routineSettings } from "./routine-config";

const settings = routineSettings.parse({
  agentId: "a",
  name: "r",
  time: "09:00",
  timezone: "UTC",
  overlap: "skip",
  prompt: "Check",
  check: { command: ["check"], timeoutMs: 100 },
});

test("bounds output and rejects nonzero exits with inspectable failure codes", async () => {
  for (const [output, exitCode, code] of [
    ["x".repeat(16 * 1024 + 1), 0, "precheck_output_limit"],
    ['{"wakeAgent":true}', 1, "precheck_failed"],
  ] as const) {
    const ctx = makeCommandContext({ params: {}, storage: createMemoryStorage() });
    let stopped = false;
    ctx.process.spawn = () => ({
      id: "check",
      started: Promise.resolve(),
      exited: Promise.resolve({ code: exitCode, signal: null }),
      write: async () => {},
      end: async () => {},
      kill: async () => {
        stopped = true;
      },
      async *events() {
        yield { type: "stdout", data: new TextEncoder().encode(output) };
        yield { type: "exit", exit: { code: exitCode, signal: null } };
      },
    });
    await expect(evaluateCheck(ctx, "w", settings, null)).rejects.toMatchObject({ code });
    expect(stopped).toBe(true);
  }
});

test("stops a timed-out check before returning and never accepts its partial output", async () => {
  const ctx = makeCommandContext({ params: {}, storage: createMemoryStorage() });
  const stopped = Promise.withResolvers<void>();
  ctx.process.spawn = () => ({
    id: "check",
    started: Promise.resolve(),
    exited: Promise.resolve({ code: null, signal: "SIGTERM" }),
    treeExited: stopped.promise,
    write: async () => {},
    end: async () => {},
    kill: async () => {
      stopped.resolve();
    },
    async *events() {
      await stopped.promise;
      yield { type: "exit", exit: { code: null, signal: "SIGTERM" } };
    },
  });
  await expect(evaluateCheck(ctx, "w", settings, null)).rejects.toMatchObject({ code: "precheck_timeout" });
});
