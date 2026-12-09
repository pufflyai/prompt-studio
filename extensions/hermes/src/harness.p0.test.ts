import { expect, mock, test } from "bun:test";
import type { HarnessContext, HarnessStartInput } from "@pstdio/sdk/extensions";
import { harness } from "./harness";

test("stopping before admission does not start local or gateway work", async () => {
  const state = Promise.withResolvers<undefined>();
  const request = mock(async () => {
    throw new Error("Stop started a gateway request");
  });
  const ctx = {
    projectId: "project",
    state: { get: () => state.promise },
    connections: { request },
  } as unknown as HarnessContext;
  const input = {
    sessionId: "session",
    prompt: "Hello",
    events: { getMessages: () => [], push: () => {} },
  } as unknown as HarnessStartInput;

  const run = await harness.start(ctx, input);
  const stopped = run.stop();
  state.resolve(undefined);
  await stopped;
  await expect(run.done).resolves.toEqual({ status: "cancelled" });
  expect(request).not.toHaveBeenCalled();
});

test("releases an admitted gateway run if status polling is lost", async () => {
  const request = mock(async (_connectionId: string, input: { method: string; path: string }) => {
    switch (input.path) {
      case "/v1/capabilities":
        return { status: 200, body: { platform: "hermes-agent", features: { run_submission: true } } };
      case "/v1/models":
        return { status: 200, body: { data: [{ id: "model" }] } };
      case "/v1/runs":
        return { status: 202, body: { run_id: "run-1" } };
      case "/v1/runs/run-1/stop":
        return { status: 200, body: { status: "cancelled" } };
      default:
        return { status: 503 };
    }
  });
  const ctx = {
    projectId: "project",
    state: { get: async () => undefined, set: async () => {} },
    connections: { request },
  } as unknown as HarnessContext;
  const input = {
    sessionId: "session",
    prompt: "Hello",
    events: { getMessages: () => [], push: () => {} },
  } as unknown as HarnessStartInput;

  const run = await harness.start(ctx, input);
  await expect(run.done).resolves.toEqual({ status: "failed" });
  expect(request.mock.calls.at(-1)?.[1]).toMatchObject({ method: "POST", path: "/v1/runs/run-1/stop" });
});
