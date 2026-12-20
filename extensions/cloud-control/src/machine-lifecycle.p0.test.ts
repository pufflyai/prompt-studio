import { expect, spyOn, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { localMachineFixture } from "./local-machine.test-fixture";
import { createMachineWatch } from "./machine-watch";
import type { ControllerMachine } from "./machines";
import { createRunStorage } from "./testing/run-storage-fixture";

test("a timed-out machine watch request retries with its existing transport deadline", async () => {
  const f = await localMachineFixture(() => Response.json({}));
  const deadlines: number[] = [];
  const ctx = makeCommandContext({ storage: createRunStorage(), params: {} });
  const timeout = spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    deadlines.push(milliseconds);
    return new AbortController().signal;
  });
  let reads = 0;
  const watch = createMachineWatch(() => ({
    ...f.ref.instances,
    request: async <T>(_instance: string, _path: string, options?: RequestInit) => {
      expect(options?.signal).toBeDefined();
      reads++;
      if (reads === 2) throw new DOMException("Transport deadline", "TimeoutError");
      const machine = { id: f.ref.machineId, state: reads === 1 ? "ready" : "succeeded", change_cursor: reads };
      return (reads === 1 ? machine : { workspace: machine, changed: true }) as T;
    },
  }));
  try {
    expect(await watch.run(ctx, { instance: f.ref.instanceId, machineId: f.ref.machineId })).toMatchObject({
      state: "succeeded" satisfies ControllerMachine["state"],
    });
    expect(reads).toBe(3);
    expect(deadlines).toEqual([35_000, 35_000, 35_000]);
  } finally {
    timeout.mockRestore();
    await f.close();
  }
});
