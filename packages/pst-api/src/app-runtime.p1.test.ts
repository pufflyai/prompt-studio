import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { apiWebSocket } from "./app";
import type { RuntimeHost } from "./features/runtime/routes";
import { createTestApp } from "./test-utils/create-test-app";

const runtimeOrigin = "http://127.0.0.1:43123";
const runtimeHost: RuntimeHost = {
  announceShutdown: () => {},
  instanceId: "runtime-one",
  origin: () => runtimeOrigin,
  ownerType: () => "persistent",
  promote: async () => {},
  shutdown: async () => {},
  subscribe: () => () => {},
  token: "runtime-secret",
  browserOwnerToken: "native-owner-secret",
};

setDefaultTimeout(10_000);

let handle: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  handle = await createTestApp({ host: { kind: "runtime", runtime: runtimeHost } });
  handle.app.get("/v1/test-secret-error", () => {
    throw new Error("failed with runtime-secret");
  });
});

afterAll(async () => {
  await handle?.close();
});

const loginCode = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get("browser-login") ?? "";

const redeemLoginCode = (code: string) =>
  handle.app.request(`${runtimeOrigin}/runtime/browser-session`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: runtimeOrigin },
    body: JSON.stringify({ code }),
  });

const signInBrowser = async (owner = false) => {
  const created = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, {
    method: "POST",
    headers: {
      authorization: "Bearer runtime-secret",
      ...(owner ? { "x-pstdio-owner-bootstrap": "native-owner-secret" } : {}),
    },
  });
  const { url } = (await created.json()) as { url: string };
  const { secret } = (await (await redeemLoginCode(loginCode(url))).json()) as { secret: string };
  return secret;
};

describe("runtime authentication", () => {
  test("signs a browser in once through a login link that a bearer holder created", async () => {
    const created = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, {
      method: "POST",
      headers: { authorization: "Bearer runtime-secret" },
    });
    expect(created.status).toBe(200);
    const { url } = (await created.json()) as { url: string };
    expect(url).toStartWith(`${runtimeOrigin}/#browser-login=`);
    expect(url).not.toContain("runtime-secret");

    const code = loginCode(url);
    const redeemed = await redeemLoginCode(code);
    expect(redeemed.status).toBe(200);
    const { secret } = (await redeemed.json()) as { secret: string };
    expect(secret).not.toBe("runtime-secret");

    expect((await redeemLoginCode(code)).status).toBe(401);
  });

  test("only the runtime token can create a login link", async () => {
    const anonymous = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, { method: "POST" });
    expect(anonymous.status).toBe(401);

    const browser = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, {
      method: "POST",
      headers: { authorization: `Bearer ${await signInBrowser()}` },
    });
    expect(browser.status).toBe(401);
  });

  test("accepts the browser session as a bearer header for REST and SSE", async () => {
    const authorization = `Bearer ${await signInBrowser()}`;

    const rest = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
      headers: { authorization, origin: runtimeOrigin },
    });
    expect(rest.status).toBe(200);

    const controller = new AbortController();
    const sse = await handle.app.request(`${runtimeOrigin}/v1/sync/stream`, {
      headers: { authorization },
      signal: controller.signal,
    });
    expect(sse.status).toBe(200);
    expect(sse.headers.get("content-type")).toContain("text/event-stream");
    controller.abort();
    await sse.body?.cancel();
  });

  test("rejects the browser session replayed as a cookie by another local server", async () => {
    const cookie = `pstdio_runtime_session=${await signInBrowser()}`;

    const rest = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
      headers: { cookie, host: "127.0.0.1:43123" },
    });
    expect(rest.status).toBe(401);

    const websocket = await handle.app.request(`${runtimeOrigin}/v1/terminal`, {
      headers: { connection: "Upgrade", cookie, host: "127.0.0.1:43123", upgrade: "websocket" },
    });
    expect(websocket.status).toBe(401);
  });

  test("authenticates the terminal WebSocket through its protocol list without echoing the secret", async () => {
    const secret = await signInBrowser();
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handle.app.fetch, websocket: apiWebSocket });
    try {
      const socket = new WebSocket(`ws://127.0.0.1:${server.port}/v1/terminal`, ["pstdio", `pstdio.bearer.${secret}`]);
      const protocol = await new Promise<string>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(socket.protocol));
        socket.addEventListener("error", () => reject(new Error("The terminal handshake failed.")));
      });
      socket.close();

      expect(protocol).toBe("pstdio");
    } finally {
      await server.stop(true);
    }
  });

  test("allows signed read-only webview assets from opaque origins without cookies", async () => {
    const basePath = handle.deps.extensionWebviewAccess
      .runtimeUrl({ installedExtensionId: "missing", webviewId: "missing" })
      .replace(/\/runtime$/, "");

    for (const path of [`${basePath}/runtime`, `${basePath}/assets/module.js`]) {
      const response = await handle.app.request(`${runtimeOrigin}${path}`, {
        headers: { origin: "null" },
      });

      expect(response.status).not.toBe(401);
      expect(response.status).not.toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBe("null");
      expect(response.headers.get("access-control-allow-credentials")).toBeNull();
      expect(response.headers.get("vary")).toContain("Origin");
    }

    const head = await handle.app.request(`${runtimeOrigin}${basePath}/runtime`, {
      method: "HEAD",
      headers: { origin: "null" },
    });
    expect(head.status).not.toBe(401);
    expect(head.status).not.toBe(403);
    expect(head.headers.get("access-control-allow-origin")).toBe("null");

    const navigation = await handle.app.request(`${runtimeOrigin}${basePath}/runtime`);
    expect(navigation.status).toBe(200);

    const invalidCapability = await handle.app.request(`${runtimeOrigin}${basePath}x/runtime`, {
      headers: { origin: "null" },
    });
    expect(invalidCapability.status).toBe(404);

    const nonAsset = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
      headers: { origin: "null" },
    });
    expect(nonAsset.status).toBe(403);

    const mutation = await handle.app.request(`${runtimeOrigin}${basePath}/runtime`, {
      method: "POST",
      headers: { origin: "null" },
    });
    expect(mutation.status).toBe(404);

    const preflight = await handle.app.request(`${runtimeOrigin}${basePath}/runtime`, {
      method: "OPTIONS",
      headers: { origin: "null", "access-control-request-method": "GET" },
    });
    expect(preflight.status).toBe(404);

    const foreign = await handle.app.request(`${runtimeOrigin}${basePath}/runtime`, {
      headers: { origin: "http://attacker.example" },
    });
    expect(foreign.status).toBe(403);
  });

  test("invalidates webview capabilities when the runtime is replaced", async () => {
    const previous = await createTestApp();
    let staleRuntimeUrl: string;
    try {
      staleRuntimeUrl = previous.deps.extensionWebviewAccess.runtimeUrl({
        installedExtensionId: "missing",
        webviewId: "missing",
      });
    } finally {
      await previous.close();
    }
    const response = await handle.app.request(`${runtimeOrigin}${staleRuntimeUrl}`, {
      headers: { origin: "null" },
    });

    expect(response.status).toBe(404);
  });

  test("rejects arbitrary origins and unauthenticated WebSocket handshakes", async () => {
    const foreign = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
      headers: { authorization: "Bearer runtime-secret", origin: "http://attacker.example" },
    });
    expect(foreign.status).toBe(403);

    const websocket = await handle.app.request(`${runtimeOrigin}/v1/terminal`, {
      headers: { connection: "Upgrade", origin: runtimeOrigin, upgrade: "websocket" },
    });
    expect(websocket.status).toBe(401);
  });

  test("allows only exact-origin credentialed preflights", async () => {
    const exact = await handle.app.request(`${runtimeOrigin}/v1/projects`, {
      method: "OPTIONS",
      headers: {
        origin: runtimeOrigin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, prefer",
      },
    });
    expect(exact.status).toBe(204);
    expect(exact.headers.get("access-control-allow-origin")).toBe(runtimeOrigin);
    expect(exact.headers.get("access-control-allow-credentials")).toBe("true");
    expect(exact.headers.get("access-control-allow-headers")?.split(", ")).toContain("prefer");

    const foreign = await handle.app.request(`${runtimeOrigin}/v1/projects`, {
      method: "OPTIONS",
      headers: { origin: "http://attacker.example", "access-control-request-method": "GET" },
    });
    expect(foreign.status).toBe(403);
  });

  test("keeps only liveness public while protecting readiness details and API documentation", async () => {
    expect((await handle.app.request(`${runtimeOrigin}/healthz`)).status).toBe(200);
    expect((await handle.app.request(`${runtimeOrigin}/ping`)).status).toBe(200);
    expect((await handle.app.request(`${runtimeOrigin}/readyz`)).status).toBe(401);
    expect((await handle.app.request(`${runtimeOrigin}/openapi.json`)).status).toBe(401);
    expect(
      (
        await handle.app.request(`${runtimeOrigin}/readyz`, {
          headers: { authorization: "Bearer runtime-secret" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await handle.app.request(`${runtimeOrigin}/openapi.json`, {
          headers: { authorization: "Bearer runtime-secret" },
        })
      ).status,
    ).toBe(200);
  });

  test("redacts the runtime token from API error payloads", async () => {
    const response = await handle.app.request(`${runtimeOrigin}/v1/test-secret-error`, {
      headers: { authorization: "Bearer runtime-secret" },
    });
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("failed with [Redacted]");
  });
});

describe("app host ownership", () => {
  test("uses the runtime token when a different standalone token is present", async () => {
    const previousToken = process.env.PSTDIO_API_TOKEN;
    process.env.PSTDIO_API_TOKEN = "standalone-secret";
    const runtimeHost: RuntimeHost = {
      announceShutdown: () => {},
      instanceId: "runtime-with-ambient-token",
      origin: () => runtimeOrigin,
      ownerType: () => "persistent",
      promote: async () => {},
      shutdown: async () => {},
      subscribe: () => () => {},
      token: "runtime-secret",
    };

    const handle = await createTestApp({
      databasePath: ":memory:",
      host: { kind: "runtime", runtime: runtimeHost },
    });

    try {
      const response = await handle.app.request(`${runtimeOrigin}/runtime/ready`, {
        headers: { authorization: "Bearer runtime-secret" },
      });

      expect(response.status).toBe(200);
    } finally {
      await handle.close();
      if (previousToken === undefined) {
        delete process.env.PSTDIO_API_TOKEN;
      } else {
        process.env.PSTDIO_API_TOKEN = previousToken;
      }
    }
  });
});

test("normal browser command actions carry local owner proof into isolated handlers", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { EXTENSION_API_VERSION } = await import("pst-api-contracts/extension-kernel");
  const source = await mkdtemp(join(tmpdir(), "owner-authority-"));
  try {
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "owner-authority",
        publisher: "example",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      }),
    );
    await writeFile(
      join(source, "extension.ts"),
      `const can = async action => {
        try { await action(); return true; } catch { return false; }
      };
      const privateAccess = async ctx => ({
        storage: await can(() => ctx.storage.private.read("example")),
        status: await can(() => ctx.account.projectPrivacy.status()),
      });
      export default { commands:[
        {id:"inspect",ref:{kind:"command",id:"inspect"},title:"Inspect",run:ctx=>ctx.invocation.authority},
        {id:"private-access",ref:{kind:"command",id:"private-access"},title:"Private access",run:privateAccess},
        {id:"private-action",ref:{kind:"command",id:"private-action"},title:"Private action",requiresOwnerConfirmation:true,
          async run(ctx) {
            return { owner: await privateAccess(ctx), nested: (await ctx.commands.execute({kind:"command",id:"private-access"})).value };
          }},
        {id:"change",ref:{kind:"command",id:"change"},title:"Change",requiresOwnerConfirmation:true,run:ctx=>ctx.invocation.authority},
        {id:"nested",ref:{kind:"command",id:"nested"},title:"Nested",requiresOwnerConfirmation:true,run:ctx=>ctx.commands.execute({kind:"command",id:"change"})}
      ], middlewares: [
        { id:"private-check",ref:{kind:"middleware",id:"private-check"},command:{kind:"command",id:"private-action"},
          async run(ctx) {
            const access = await privateAccess(ctx);
            if (access.storage || access.status) return ctx.commands.reject({code:"private_boundary",reason:"Private capabilities belong to the approved action"});
          } }
      ] };`,
    );
    const project = await handle.deps.projectService.create({ name: "Local owner authority" });
    await handle.deps.accountService.registerLocalProject(project.id);
    await handle.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      installName: "owner-authority",
      extensionId: "example.owner-authority",
      name: "owner-authority",
      displayName: "Owner authority",
      sourcePath: source,
      sourceKind: "local_path",
      manifest: {},
    });
    const call = async (token: string, command = "inspect", ownerConfirmed?: true) => {
      const response = await handle.app.request(
        `${runtimeOrigin}/v1/projects/${project.id}/extensions/commands/example.owner-authority.command.${command}/execute`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json", origin: runtimeOrigin },
          body: JSON.stringify({ source: "dashboard", ownerConfirmed, metadata: { principalId: "forged" } }),
        },
      );
      expect(response.status).toBe(200);
      return (await response.json()).outcome;
    };
    expect(await call("runtime-secret")).toMatchObject({ value: { version: 1, subject: null } });
    expect(await call(await signInBrowser())).toMatchObject({ value: { version: 1, subject: null } });
    const owner = await signInBrowser(true);
    expect(await call(owner)).toMatchObject({ value: { version: 1, subject: null } });
    expect(await call(owner, "inspect", true)).toMatchObject({ value: { version: 1, subject: null } });
    expect(await call(owner, "change")).toMatchObject({ code: "owner_confirmation_required" });
    expect(await call("runtime-secret", "change", true)).toMatchObject({
      code: "owner_confirmation_required",
      reason: "Run this action directly in the Prompt Studio desktop app.",
    });
    expect(await call(owner, "nested", true)).toMatchObject({ value: { code: "owner_confirmation_required" } });
    expect(await call(owner, "private-action", true)).toMatchObject({
      value: { owner: { storage: true, status: true }, nested: { storage: false, status: false } },
    });
    expect((await call(owner, "change", true)).value).toMatchObject({
      version: 1,
      projectId: project.id,
      subject: { kind: "human" },
    });
  } finally {
    await rm(source, { recursive: true, force: true });
  }
});

test("the ordinary API bearer cannot bootstrap owner authority", async () => {
  const response = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, {
    method: "POST",
    headers: { authorization: "Bearer runtime-secret", "x-pstdio-owner-bootstrap": "runtime-secret" },
  });
  expect(response.status).toBe(401);
  const browser = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, {
    method: "POST",
    headers: { authorization: `Bearer ${await signInBrowser(true)}` },
  });
  expect(browser.status).toBe(401);
});

test("live state sockets require the owner and an active view token, and reject events", async () => {
  const path = "/v1/projects/project/resource-live";
  const ordinary = await signInBrowser();
  const denied = await handle.app.request(runtimeOrigin + path, {
    headers: { authorization: `Bearer ${ordinary}`, upgrade: "websocket" },
  });
  expect(denied.status).toBe(403);
  const secret = await signInBrowser(true);
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handle.app.fetch, websocket: apiWebSocket });
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}${path}`, ["pstdio", `pstdio.bearer.${secret}`]);
  try {
    const token = crypto.randomUUID();
    const response = Promise.withResolvers<string>();
    socket.onopen = () => socket.send(JSON.stringify({ token, id: 1, message: { kind: "state", value: null } }));
    socket.onerror = () => response.reject(new Error("state socket failed"));
    socket.onmessage = ({ data }) => response.resolve(data);
    expect(JSON.parse(await response.promise)).toEqual({ id: 1, result: "unavailable" });
    const live = handle.deps.nativeDocuments.resources;
    live.bind("project", async () => ({ available: () => true, send: async () => true, close() {} }));
    const arrived = Promise.withResolvers<void>();
    const open = () =>
      live.open({
        projectId: "project",
        resource: "board",
        definition: { state: { x: "number" }, events: {} },
        participant: { personId: "human", deviceId: "device", displayName: "Member", actor: { kind: "human" } },
        receive: (update) => {
          if (update.kind === "snapshot" && update.people.some((p) => p.views.some((v) => v.state?.x === 45)))
            arrived.resolve();
        },
      });
    const first = await open();
    const second = await open();
    try {
      const accepted = Promise.withResolvers<string>();
      socket.onmessage = ({ data }) => accepted.resolve(data);
      socket.send(JSON.stringify({ token: first.token, id: 3, message: { kind: "state", value: { x: 45 } } }));
      expect(JSON.parse(await accepted.promise)).toEqual({ id: 3, result: "sent" });
      await arrived.promise;
    } finally {
      first.close();
      second.close();
    }
    const closed = Promise.withResolvers<number>();
    socket.onclose = ({ code }) => closed.resolve(code);
    socket.send(JSON.stringify({ token, id: 2, message: { kind: "event", name: "pulse", value: {} } }));
    expect(await closed.promise).toBe(1008);
  } finally {
    socket.close();
    await server.stop(true);
  }
});
