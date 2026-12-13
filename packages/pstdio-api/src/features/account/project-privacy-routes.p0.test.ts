import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createClient } from "@pstdio/sdk/client";
import { createNativeAccount } from "../../services/account/native-account";
import type { AppBindings } from "../../types";
import { createAccountRoutes } from "./routes";

test("private export and deletion require host owner proof while signed out, including delegated browser calls", async () => {
  const root = await mkdtemp(join(tmpdir(), "project-private-routes-"));
  const account = createNativeAccount({
    file: join(root, "native-account.json"),
    environment: { get: async () => ({ environmentId: "device" }) },
    projects: { get: async (id) => ({ id, name: "Synthetic project" }) as never },
  });
  const app = new OpenAPIHono<AppBindings>();
  let ownerProof = false;
  // This isolated fixture supplies the same trusted variable as the separately qualified runtime owner middleware.
  app.use("*", async (c, next) => {
    c.set("invocationHuman", ownerProof);
    await next();
  });
  app.route("/v1", createAccountRoutes(account));
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
  const request = (path: string, method = "GET", headers: Record<string, string> = {}) =>
    fetch(`${server.url.origin}/v1/account/projects/project/private-data/${path}`, { method, headers });
  try {
    await account.registerLocalProject("project");
    await account.privateData.storage("project", "example.disabled").write("owner", "synthetic private text");
    expect((await request("export", "POST")).status).toBe(400);
    expect((await request("delete", "POST")).status).toBe(400);
    ownerProof = true;
    expect((await request("export", "POST", { "x-pstdio-invocation-token": "untrusted" })).status).toBe(400);
    expect((await request("export", "POST", { "x-pstdio-invocation-token": "" })).status).toBe(400);
    const owner = createClient({ baseUrl: server.url.origin });
    expect((await owner.account.projectPrivacy.status("project")).decisionRequired).toBe(true);
    expect(await owner.account.projectPrivacy.export("project")).toEqual([
      { extensionId: "example.disabled", key: "owner", text: "synthetic private text" },
    ]);
    expect((await request("status", "GET", { "x-synthetic-owner": "yes" })).headers.get("cache-control")).toBe(
      "no-store",
    );
    await owner.account.projectPrivacy.delete("project");
    expect(await owner.account.projectPrivacy.status("project")).toEqual({
      sealed: true,
      decisionRequired: false,
      entries: [],
    });
  } finally {
    await account.close();
    await server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
