import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { listExtensions, listUsers } from "./deployed-directory";
import { createRunStorage } from "./testing/run-storage-fixture";

const context = () => makeCommandContext({ storage: createRunStorage(), params: {} });
test("PSX follows stable catalog cursors on the selected deployment", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname !== "/psx/api/catalog") return new Response(null, { status: 404 });
      const more = url.searchParams.get("cursor") === "test.first";
      const id = more ? "test.second" : "test.first";
      return Response.json({
        items: [{ id, displayName: id, description: "Sample", icon: "bot", version: "2.0.0" }],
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
    expect(result.items).toMatchObject([{ id: "test.first", icon: "bot", version: "2.0.0" }]);
    const more = await listExtensions.run(ctx, { cursor: result.nextCursor! });
    expect(more.items.map((item) => item.id)).toEqual(["test.second"]);
    expect(more.nextCursor).toBeNull();
  } finally {
    await server.stop(true);
  }
});

test("older catalogs resolve stable versions and allow only matching registry icons", async () => {
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path === "/psx/api/catalog")
        return Response.json({
          items: [
            { id: "test.named", icon: "Hourglass" },
            { id: "test.custom", icon: "./api/test/custom/1.2.3/icon" },
            { id: "test.external", icon: "https://another.invalid/icon", version: "2.0.0" },
            { id: "test.missing", icon: "./api/test/custom/1.2.3/icon" },
          ].map((row) => ({ ...row, displayName: row.id, description: "Sample" })),
          nextCursor: null,
        });
      if (path === "/psx/api/test/named/versions")
        return Response.json({
          versions: [
            { version: "1.10.0", withdrawn: false },
            { version: "1.9.2", withdrawn: false },
            { version: "3.0.0", withdrawn: true },
            { version: "4.0.0-alpha", withdrawn: false },
          ],
        });
      return new Response(null, { status: 503 });
    },
  });
  try {
    const ctx = context();
    ctx.account.deployment = async () => ({
      managerOrigin: new URL("/accounts", server.url).href,
      activeManagerOrigin: null,
      deploymentOrigin: server.url.origin,
    });
    const result = await listExtensions.run(ctx, {});
    expect(result.items).toMatchObject([
      { icon: "Hourglass", version: "1.10.0" },
      { icon: new URL("/psx/api/test/custom/1.2.3/icon", server.url).href, version: "1.2.3" },
      { icon: null, version: "2.0.0" },
      { icon: null, version: undefined },
    ]);
    expect(requests.sort()).toEqual([
      "/psx/api/catalog",
      "/psx/api/test/missing/versions",
      "/psx/api/test/named/versions",
    ]);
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
    avatarUrl: "https://lh3.googleusercontent.com/a/sample",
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
