import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { listExtensions, listUsers } from "./deployed-directory";

const context = () => makeCommandContext({ storage: createMemoryStorage(), params: {} });
test("PSX follows stable catalog cursors on the selected deployment", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname !== "/psx/api/catalog") return new Response(null, { status: 404 });
      const more = url.searchParams.get("cursor") === "test.first";
      const id = more ? "test.second" : "test.first";
      return Response.json({
        items: [{ id, displayName: id, description: "Sample", icon: "unused" }],
        nextCursor: more ? null : id,
      });
    },
  });
  try {
    const ctx = context();
    ctx.account.deployment = async () => ({
      managerOrigin: "https://saved.invalid/accounts",
      activeManagerOrigin: new URL("/accounts", server.url).href,
      deploymentOrigin: server.url.origin,
    });
    const result = await listExtensions.run(ctx, { cursor: "z-prior" });
    expect(result.items.map((item) => item.id)).toEqual(["test.first"]);
    const more = await listExtensions.run(ctx, { cursor: result.nextCursor! });
    expect(more.items.map((item) => item.id)).toEqual(["test.second"]);
    expect(more.nextCursor).toBeNull();
  } finally {
    await server.stop(true);
  }
});

test("user pages are bound to the current operator and omit extra fields", async () => {
  const ctx = context();
  ctx.workspaces.getDefault = async () => ({ id: "local", executionKind: "local", rootPath: "/project" });
  const session = {
    accountId: "operator",
    deviceId: "device",
    managerOrigin: "https://cloud.example/accounts",
    generation: "first",
  };
  ctx.account.workspaceSession = async () => session;
  const row = {
    id: "person",
    state: "active" as const,
    email: "sample@example.org",
    provider: "Google",
    createdAt: null,
    lastSeenAt: null,
  };
  ctx.account.workspaceRequest = async ({ path, expected }) => {
    expect(expected).toEqual(session);
    expect(path).toBe("/v1/workspaces/monitoring/users?cursor=abc");
    return { status: 200, body: { items: [{ ...row, digest: "private" }], nextCursor: null } };
  };
  const result = await listUsers.run(ctx, { cursor: "abc" });
  expect(result.items).toEqual([row]);
  ctx.account.workspaceRequest = async () => ({ status: 403 });
  await expect(listUsers.run(ctx, {})).rejects.toThrow("access");
  ctx.account.workspaceRequest = async () => {
    ctx.account.workspaceSession = async () => ({ ...session, deviceId: "replacement" });
    return { status: 200, body: { items: [row], nextCursor: null } };
  };
  await expect(listUsers.run(ctx, {})).rejects.toThrow("sign-in changed");
});
