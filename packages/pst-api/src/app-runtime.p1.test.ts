import { describe, expect, setDefaultTimeout } from "bun:test";
import { apiWebSocket } from "./app";
import type { RuntimeHost } from "./features/runtime/routes";
import { testProjectHome } from "./test-utils/test-project-home";
import type { EndpointApp } from "./test-utils/test-with-app";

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

const loginCode = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get("browser-login") ?? "";

const browserFixture = (handle: EndpointApp) => {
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

  return { handle, redeemLoginCode, signInBrowser };
};
const testRuntime = (name: string, run: (fixture: ReturnType<typeof browserFixture>) => Promise<void>) =>
  testProjectHome(name, async ({ open }) => {
    const handle = await open({ host: { kind: "runtime", runtime: runtimeHost } });
    try {
      handle.app.get("/v1/test-secret-error", () => {
        throw new Error("failed with runtime-secret");
      });
      await handle.startupSettled;
      await run(browserFixture(handle));
    } finally {
      await handle.close();
    }
  });
describe("runtime authentication", () => {
  testRuntime(
    "signs a browser in once through a login link that a bearer holder created",
    async ({ handle, redeemLoginCode }) => {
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
    },
  );

  testRuntime("only the runtime token can create a login link", async ({ handle, signInBrowser }) => {
    const anonymous = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, { method: "POST" });
    expect(anonymous.status).toBe(401);

    const browser = await handle.app.request(`${runtimeOrigin}/runtime/browser-login`, {
      method: "POST",
      headers: { authorization: `Bearer ${await signInBrowser()}` },
    });
    expect(browser.status).toBe(401);
  });

  testRuntime("accepts the browser session as a bearer header for REST and SSE", async ({ handle, signInBrowser }) => {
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

  testRuntime(
    "rejects the browser session replayed as a cookie by another local server",
    async ({ handle, signInBrowser }) => {
      const cookie = `pstdio_runtime_session=${await signInBrowser()}`;

      const rest = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
        headers: { cookie, host: "127.0.0.1:43123" },
      });
      expect(rest.status).toBe(401);

      const websocket = await handle.app.request(`${runtimeOrigin}/v1/terminal`, {
        headers: { connection: "Upgrade", cookie, host: "127.0.0.1:43123", upgrade: "websocket" },
      });
      expect(websocket.status).toBe(401);
    },
  );

  testRuntime(
    "authenticates the terminal WebSocket through its protocol list without echoing the secret",
    async ({ handle, signInBrowser }) => {
      const secret = await signInBrowser();
      const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handle.app.fetch, websocket: apiWebSocket });
      try {
        const socket = new WebSocket(`ws://127.0.0.1:${server.port}/v1/terminal`, [
          "pstdio",
          `pstdio.bearer.${secret}`,
        ]);
        const protocol = await new Promise<string>((resolve, reject) => {
          socket.addEventListener("open", () => resolve(socket.protocol));
          socket.addEventListener("error", () => reject(new Error("The terminal handshake failed.")));
        });
        socket.close();

        expect(protocol).toBe("pstdio");
      } finally {
        await server.stop(true);
      }
    },
  );

  testRuntime("allows signed read-only webview assets from opaque origins without cookies", async ({ handle }) => {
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

  testProjectHome("invalidates webview capabilities when the runtime is replaced", async ({ open }) => {
    const previous = await open();
    let staleRuntimeUrl: string;
    try {
      staleRuntimeUrl = previous.deps.extensionWebviewAccess.runtimeUrl({
        installedExtensionId: "missing",
        webviewId: "missing",
      });
    } finally {
      await previous.close();
    }
    const handle = await open({ host: { kind: "runtime", runtime: runtimeHost } });
    try {
      const response = await handle.app.request(`${runtimeOrigin}${staleRuntimeUrl}`, {
        headers: { origin: "null" },
      });

      expect(response.status).toBe(404);
    } finally {
      await handle.close();
    }
  });

  testRuntime("rejects arbitrary origins and unauthenticated WebSocket handshakes", async ({ handle }) => {
    const foreign = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
      headers: { authorization: "Bearer runtime-secret", origin: "http://attacker.example" },
    });
    expect(foreign.status).toBe(403);

    const websocket = await handle.app.request(`${runtimeOrigin}/v1/terminal`, {
      headers: { connection: "Upgrade", origin: runtimeOrigin, upgrade: "websocket" },
    });
    expect(websocket.status).toBe(401);
  });

  testRuntime("allows only exact-origin credentialed preflights", async ({ handle }) => {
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

    const foreign = await handle.app.request(`${runtimeOrigin}/v1/projects/query`, {
      method: "OPTIONS",
      headers: { origin: "http://attacker.example", "access-control-request-method": "GET" },
    });
    expect(foreign.status).toBe(403);
  });

  testRuntime(
    "keeps only liveness public while protecting readiness details and API documentation",
    async ({ handle }) => {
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
    },
  );

  testRuntime("redacts the runtime token from API error payloads", async ({ handle }) => {
    const response = await handle.app.request(`${runtimeOrigin}/v1/test-secret-error`, {
      headers: { authorization: "Bearer runtime-secret" },
    });
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("failed with [Redacted]");
  });
});

describe("app host ownership", () => {
  testProjectHome("uses the runtime token when a different standalone token is present", async ({ open }) => {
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

    let handle: EndpointApp | undefined;
    try {
      handle = await open({
        host: { kind: "runtime", runtime: runtimeHost },
      });
      const response = await handle.app.request(`${runtimeOrigin}/runtime/ready`, {
        headers: { authorization: "Bearer runtime-secret" },
      });

      expect(response.status).toBe(200);
    } finally {
      await handle?.close();
      if (previousToken === undefined) {
        delete process.env.PSTDIO_API_TOKEN;
      } else {
        process.env.PSTDIO_API_TOKEN = previousToken;
      }
    }
  });
});

testRuntime(
  "normal browser command actions carry local owner proof into isolated handlers",
  async ({ handle, signInBrowser }) => {
    const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const mode = handle.deps.extensionApiMode;
    const source = await mkdtemp(join(tmpdir(), "owner-authority-"));
    try {
      await writeFile(
        join(source, "package.json"),
        JSON.stringify({
          name: "owner-authority",
          publisher: "example",
          version: "1.0.0",
          main: "./extension.ts",
          engines: { pstdio: `^${mode.apiVersion}` },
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
        value: {
          owner: { storage: mode.storage === "legacy", status: true },
          nested: { storage: false, status: false },
        },
      });
      expect((await call(owner, "change", true)).value).toMatchObject({
        version: 1,
        projectId: project.id,
        subject: { kind: "human" },
      });
    } finally {
      await rm(source, { recursive: true, force: true });
    }
  },
);

testRuntime("the ordinary API bearer cannot bootstrap owner authority", async ({ handle, signInBrowser }) => {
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
