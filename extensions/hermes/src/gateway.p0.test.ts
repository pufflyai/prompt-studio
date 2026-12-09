import { expect, test } from "bun:test";
import type { ExtensionConnectionRequest, ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { beginRun, stopRun, waitForRun } from "./gateway";

function gatewayConnection(respond: (input: ExtensionConnectionRequest) => unknown) {
  const requests: ExtensionConnectionRequest[] = [];
  const connections: Pick<ExtensionConnectionsApi, "request"> = {
    async request<T>(_connectionId: string, input: ExtensionConnectionRequest) {
      requests.push(input);
      const body = respond(input) as T;
      return { status: input.path === "/v1/runs" ? 202 : 200, headers: {}, body };
    },
  };
  return { connections, requests };
}

test("Hermes admission retries a lost response with the same provider key and body", async () => {
  let calls = 0;
  const { connections, requests } = gatewayConnection(() => {
    if (++calls === 1) throw new Error("The admission response was lost");
    return { run_id: "run_1" };
  });
  await expect(beginRun(connections, { sessionId: "session", message: "Hello", key: "turn" })).resolves.toBe("run_1");
  expect(requests[0]).toEqual(requests[1]);
});

test("a queued Hermes turn keeps running until Hermes returns the answer", async () => {
  let reads = 0;
  const { connections, requests } = gatewayConnection(() =>
    reads++ === 0 ? { status: "queued" } : { status: "completed", output: "Hello" },
  );
  await expect(waitForRun(connections, "run_1", new AbortController().signal)).resolves.toEqual({
    status: "completed",
    text: "Hello",
  });
  expect(requests.map(({ method }) => method)).toEqual(["GET", "GET"]);
});

test("losing a status response keeps the original Hermes run observable", async () => {
  let reads = 0;
  const { connections, requests } = gatewayConnection(() => {
    if (reads++ === 0) throw new Error("Status read failed");
    return { status: "completed", output: "Hello" };
  });
  await expect(waitForRun(connections, "run_1", new AbortController().signal)).resolves.toEqual({
    status: "completed",
    text: "Hello",
  });
  expect(requests.map(({ method, path }) => [method, path])).toEqual([
    ["GET", "/v1/runs/run_1"],
    ["GET", "/v1/runs/run_1"],
  ]);
});

test("Stop awaits Hermes termination after the provider accepts the request", async () => {
  let reads = 0;
  const { connections, requests } = gatewayConnection(({ method }) => ({
    status: method === "POST" || reads++ === 0 ? "stopping" : "cancelled",
  }));
  await stopRun(connections, "run_1");
  expect(requests.map(({ method, path }) => [method, path])).toEqual([
    ["POST", "/v1/runs/run_1/stop"],
    ["GET", "/v1/runs/run_1"],
    ["GET", "/v1/runs/run_1"],
  ]);
});

test("Stop reports when the configured gateway is removed during cancellation", async () => {
  const { connections } = gatewayConnection(({ method }) => {
    if (method === "POST") return { status: "stopping" };
    throw new Error("Connection is not configured: pstdio.hermes.connection.gateway");
  });
  await expect(stopRun(connections, "run_1")).rejects.toThrow("Connection is not configured");
});

test("asks for the exact gateway approval and sends the user's one-time choice to Hermes", async () => {
  let approved = false;
  const { connections, requests } = gatewayConnection(({ method }) => {
    if (method === "POST") approved = true;
    return approved
      ? { status: "completed", output: "Hello" }
      : { status: "waiting_for_approval", approval: { request_id: "approval-1", description: "Use a tool" } };
  });
  const result = await waitForRun(connections, "run_1", new AbortController().signal, {
    async requestApproval(request) {
      expect(request).toMatchObject({ id: "approval-1", toolUseId: "approval-1" });
      return { id: request.id, decision: "approve" };
    },
  });
  expect(result).toEqual({ status: "completed", text: "Hello" });
  expect(requests[1]).toMatchObject({
    method: "POST",
    path: "/v1/runs/run_1/approval",
    body: { request_id: "approval-1", choice: "once" },
  });
});

test("responds to authority-owned approvals with the native execution generation", async () => {
  let approved = false;
  const { connections, requests } = gatewayConnection(({ method }) => {
    if (method === "POST") approved = true;
    return approved
      ? { status: "completed", output: "Hello" }
      : {
          status: "waiting_for_approval",
          pending_controls: [{ kind: "approval", prompt_id: "approval-1", execution_generation: 3 }],
        };
  });
  await waitForRun(connections, "run_1", new AbortController().signal, {
    requestApproval: async ({ id }) => ({ id, decision: "approve" }),
  });
  expect(requests[1]).toMatchObject({
    method: "POST",
    path: "/v1/runs/run_1/approval",
    body: { request_id: "approval-1", execution_generation: 3, choice: "once" },
  });
});
