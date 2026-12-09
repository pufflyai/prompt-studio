import { expect, mock, test } from "bun:test";
import type { HarnessContext, HarnessStartInput } from "@pstdio/sdk/extensions";
import { harness } from "./harness";

test("offers Hermes on a fresh device without running an installer during detection", async () => {
  const spawn = mock(() => {
    throw new Error("Detection tried to install Hermes");
  });
  const ctx = {
    process: { run: async () => ({ exitCode: 127, stdout: "", stderr: "" }), spawn },
  } as unknown as HarnessContext;

  await expect(harness.detect?.(ctx)).resolves.toEqual({ available: true });
  expect(spawn).not.toHaveBeenCalled();
});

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

test("does not report cancellation if both gateway admission receipts are lost", async () => {
  const admissionStarted = Promise.withResolvers<void>();
  const responseLost = Promise.withResolvers<void>();
  const request = mock(async (_connectionId: string, input: { method: string; path: string }) => {
    if (input.path === "/v1/capabilities")
      return { status: 200, body: { platform: "hermes-agent", features: { run_submission: true } } };
    if (input.path === "/v1/models") return { status: 200, body: { data: [{ id: "model" }] } };
    admissionStarted.resolve();
    await responseLost.promise;
    throw new Error("Lost the gateway admission response");
  });
  const ctx = {
    projectId: "project",
    state: { get: async () => undefined },
    connections: { request },
  } as unknown as HarnessContext;
  const push = mock(() => {});
  const input = {
    sessionId: "session",
    prompt: "Hello",
    events: { getMessages: () => [], push },
  } as unknown as HarnessStartInput;

  const run = await harness.start(ctx, input);
  await admissionStarted.promise;
  const stopped = run.stop();
  responseLost.resolve();
  await expect(stopped).rejects.toThrow("Could not confirm whether Hermes started the turn");
  await expect(run.done).resolves.toEqual({ status: "failed" });
  expect(JSON.stringify(push.mock.calls)).toContain("Check the gateway before retrying");
  expect(request.mock.calls.filter(([, operation]) => operation.path === "/v1/runs")).toHaveLength(2);
});
