import { expect, spyOn, test } from "bun:test";
import { ManagerRequestDenied } from "./manager-client";
import { createNativeWorkspaceRequests, workspaceSession } from "./native-workspaces";

const original = {
  managerOrigin: "https://cloud.example.test/accounts",
  relayOrigin: "https://cloud.example.test/relay",
  accountId: "account",
  deviceId: "device",
  token: "previous-fixture-credential",
};

test("a queued workspace stop cannot dispatch after signing back into the same account", async () => {
  let requested = false;
  const request = createNativeWorkspaceRequests({
    current: async () => ({ ...original, token: "new-fixture-credential" }),
    manager: async () => {
      requested = true;
      throw new Error("This operation must stop before requesting account authority");
    },
    shutdown: new AbortController().signal,
  });

  await expect(
    request({
      expected: workspaceSession(original),
      method: "POST",
      path: "/v1/workspaces/a9baf306-4959-4aea-8937-007945067117/cancel",
    }),
  ).rejects.toThrow("The Cloud account changed");
  expect(requested).toBe(false);
});

test("an older account service reports that Cloud Workspaces are unavailable", async () => {
  const request = createNativeWorkspaceRequests({
    current: async () => original,
    manager: async () => {
      throw new ManagerRequestDenied(405);
    },
    shutdown: new AbortController().signal,
  });
  await expect(
    request({ expected: workspaceSession(original), method: "GET", path: "/v1/workspaces" }),
  ).rejects.toThrow("Cloud Workspaces are unavailable on this deployment");
});

test("a workspace read distinguishes a temporary grant outage from a denied grant", async () => {
  let status = 503;
  const request = createNativeWorkspaceRequests({
    current: async () => original,
    manager: async () => {
      throw new ManagerRequestDenied(status);
    },
    shutdown: new AbortController().signal,
  });
  const input = { expected: workspaceSession(original), method: "GET", path: "/v1/workspaces" } as const;
  expect(await request(input)).toEqual({ status: 503 });
  status = 403;
  await expect(request(input)).rejects.toThrow("Account service request denied");
});

test("the native workspace broker retains failures and rejects reflected credentials", async () => {
  const request = createNativeWorkspaceRequests({
    current: async () => original,
    manager: async () => ({
      workspace_api_base_url: "https://cloud.example.test/workspaces",
      access_token: "fixture-workspace-grant",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    }),
    shutdown: new AbortController().signal,
  });
  const input = { expected: workspaceSession(original), method: "GET", path: "/v1/workspaces" } as const;
  const network = spyOn(globalThis, "fetch");
  try {
    network.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await request(input)).toEqual({ status: 503 });
    const refused = Object.assign(new Error("Unable to connect"), { code: "ConnectionRefused" });
    network.mockRejectedValueOnce(refused);
    expect(await request(input)).toEqual({ status: 503 });
    const canceled = new DOMException("Canceled", "AbortError");
    network.mockRejectedValueOnce(canceled);
    await expect(request(input)).rejects.toBe(canceled);
    const interrupted = (status: number) =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.error(new TypeError("connection closed")),
        }),
        { status },
      );
    network.mockResolvedValueOnce(interrupted(200));
    expect(await request(input)).toEqual({ status: 503 });
    network.mockResolvedValueOnce(interrupted(403));
    expect(await request(input)).toEqual({ status: 403 });
    network.mockResolvedValueOnce(new Response("{", { status: 503, headers: { "content-type": "application/json" } }));
    expect(await request(input)).toEqual({ status: 503 });
    network.mockResolvedValueOnce(new Response("Ingress error page", { status: 503 }));
    expect(await request(input)).toEqual({ status: 503, body: { error: "Cloud Workspaces returned HTTP 503." } });
    network.mockResolvedValueOnce(Response.json({ reflected: "fixture-workspace-grant" }));
    await expect(request(input)).rejects.toThrow("reflected the configured credential");
  } finally {
    network.mockRestore();
  }
});
