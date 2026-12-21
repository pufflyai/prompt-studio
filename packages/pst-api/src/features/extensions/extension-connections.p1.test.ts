import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createMemoryConnectionSecretStore } from "./connection-secret-store";

const RUNTIME_TOKEN = "runtime-test-token";
const writeConnectionExtension = (root: string, apiVersion: string, scope: "project" | "global", endpoint?: string) => {
  const extensionRoot = join(root, "extensions", "connection-test");
  mkdirSync(extensionRoot, { recursive: true });
  writeFileSync(
    join(extensionRoot, "package.json"),
    JSON.stringify({
      name: "connection-test",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${apiVersion}` },
    }),
  );
  writeFileSync(
    join(extensionRoot, "extension.ts"),
    `export default {
      connections: [{
        id: "control-plane",
        ref: { kind: "connection", id: "control-plane" },
        label: "Control plane",
        transport: "http",
        scope: "${scope}",
        ${
          endpoint
            ? `baseUrl: ${JSON.stringify(endpoint)}, auth: { type: "header", headerName: "Cookie", valuePrefix: "token=" },`
            : 'auth: { type: "bearer" },'
        }
        allowedMethods: ["GET"],
        allowedPathPrefixes: ["/v1/workspaces"],
        check: { method: "GET", path: "/v1/workspaces/health" },
      }],
    };`,
  );
  return extensionRoot;
};

type Scope = "project" | "global";

const setupConnectionRoutes = async (created: EndpointApp, tempRoot: string, scope: Scope) => {
  const writeExtension = (next: Scope, endpoint?: string) =>
    writeConnectionExtension(tempRoot, created.deps.extensionApiMode.apiVersion, next, endpoint);
  const runtimeRequest = (path: string, init: RequestInit = {}) =>
    created.app.request(path, {
      ...init,
      headers: {
        authorization: `Bearer ${RUNTIME_TOKEN}`,
        ...Object.fromEntries(new Headers(init.headers).entries()),
      },
    });
  const projectResponse = await runtimeRequest("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Connection Project" })),
  });
  const projectId = (await projectResponse.json()).id;
  const sourcePath = writeExtension(scope);
  const enableResponse = await runtimeRequest(`/v1/projects/${projectId}/extensions/installed/connection-test/enable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      displayName: "Connection Test",
      extensionId: "pstdio.connection-test",
      manifest: { id: "pstdio.connection-test", name: "connection-test" },
      name: "connection-test",
      sourceHash: null,
      sourceKind: "local_path",
      sourcePath,
      sourceRef: null,
      version: null,
    }),
  });
  expect(enableResponse.status).toBe(200);
  const { instanceId } = await enableResponse.json();

  const connectionPath = `/v1/projects/${projectId}/extension-connections/pstdio.connection-test/control-plane`;
  return { created, projectId, instanceId, connectionPath, runtimeRequest, writeExtension };
};

const testConnection = (
  name: string,
  scope: Scope,
  run: (
    fixture: Awaited<ReturnType<typeof setupConnectionRoutes>> & {
      secrets: ReturnType<typeof createMemoryConnectionSecretStore>;
    },
  ) => Promise<void>,
) =>
  testProjectHome(name, async ({ root, open }) => {
    const secrets = createMemoryConnectionSecretStore();
    const created = await open({ host: { kind: "standalone", token: RUNTIME_TOKEN }, connectionSecretStore: secrets });
    try {
      await created.startupSettled;
      await run({ ...(await setupConnectionRoutes(created, root, scope)), secrets });
    } finally {
      await created.close();
    }
  });

for (const lifecycle of ["disabled", "uninstalled"] as const) {
  testConnection(
    `selects one same-origin sign-in after an extension is ${lifecycle}`,
    "global",
    async ({ created, connectionPath, instanceId, projectId, runtimeRequest, secrets, writeExtension }) => {
      const origin = "https://control.example.test";
      const instancePath = `/v1/projects/${projectId}/extensions/${instanceId}`;
      const configure = (secret: string, credentialScope?: "project") =>
        runtimeRequest(connectionPath, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ baseUrl: `${origin.toUpperCase()}:443/api`, secret, credentialScope }),
        });
      const revokePath = (parameters: Record<string, string>) =>
        `${connectionPath}?${new URLSearchParams({ credentialScope: "all-projects", ...parameters })}`;
      const revoke = (parameters: Record<string, string>) =>
        runtimeRequest(revokePath(parameters), { method: "DELETE" });
      const saved = async () => (await Promise.all((await secrets.listRefs()).map(secrets.get))).sort();
      const listPath = `/v1/projects/${projectId}/extension-connections`;
      const list = async () => (await runtimeRequest(listPath)).json();
      const signIns = ["global", "shared"].map((signInScope) => ({
        extensionId: "pstdio.connection-test",
        connectionId: "control-plane",
        origin,
        signInScope,
      }));

      const global = await configure("global-canary");
      expect(await global.json()).toMatchObject({ scope: "global", configured: true });
      writeExtension("project");
      expect((await runtimeRequest(`${instancePath}/reload`, { method: "POST" })).status).toBe(200);
      const shared = await configure("shared-canary");
      const sharedRecord = await shared.json();
      expect(sharedRecord).toMatchObject({ configured: true });
      expect(sharedRecord.scope).toBeUndefined();
      expect((await configure("private-canary", "project")).status).toBe(200);
      expect(await saved()).toEqual(["global-canary", "private-canary", "shared-canary"]);
      expect(await list()).toMatchObject({ connections: [{ configured: true }], savedSignIns: signIns });

      if (lifecycle === "disabled") {
        const changed = await runtimeRequest(instancePath, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        });
        expect(changed.status).toBe(200);
      } else {
        const removed = await runtimeRequest(`${instancePath}?deleteUserData=true`, { method: "DELETE" });
        expect(removed.status).toBe(204);
      }
      const before =
        lifecycle === "disabled"
          ? ["global-canary", "private-canary", "shared-canary"]
          : ["global-canary", "shared-canary"];
      const signInScope = lifecycle === "disabled" ? "shared" : "global";
      expect(await saved()).toEqual(before);
      expect(await list()).toEqual({ connections: [], savedSignIns: signIns });
      expect((await created.app.request(listPath)).status).toBe(401);
      expect((await revoke({ origin })).status).toBe(400);
      expect((await revoke({ signInScope })).status).toBe(400);
      expect((await revoke({ origin, signInScope, credentialScope: "project" })).status).toBe(400);
      expect((await revoke({ origin: `${origin}/api`, signInScope })).status).toBe(400);
      expect((await created.app.request(revokePath({ origin, signInScope }), { method: "DELETE" })).status).toBe(401);
      const wrongOrigin = await revoke({ origin: "https://other.example.test", signInScope });
      expect(await saved()).toEqual(before);

      const selected = await revoke({ origin: origin.toUpperCase(), signInScope });
      expect({ wrongOrigin: wrongOrigin.status, selected: selected.status, saved: await saved() }).toEqual({
        wrongOrigin: signInScope === "global" ? 400 : 204,
        selected: 204,
        saved: before.filter((secret) => secret !== `${signInScope}-canary`),
      });
      expect((await revoke({ origin, signInScope })).status).toBe(204);
      expect(await saved()).toEqual(before.filter((secret) => secret !== `${signInScope}-canary`));
      expect(await list()).toEqual({
        connections: [],
        savedSignIns: signIns.filter((signIn) => signIn.signInScope !== signInScope),
      });
    },
  );
}
testConnection(
  "a declared endpoint locks configuration and never uses an old different-origin credential",
  "project",
  async ({ connectionPath, instanceId, projectId, runtimeRequest, writeExtension }) => {
    const received: (string | null)[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        received.push(request.headers.get("cookie"));
        return Response.json({ ok: true });
      },
    });
    const oldServer = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        received.push("unexpected request to the old endpoint");
        return Response.json({ ok: false });
      },
    });
    try {
      const configure = (baseUrl: string, secret?: string) =>
        runtimeRequest(connectionPath, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ baseUrl, secret }),
        });
      const check = () => runtimeRequest(`${connectionPath}/check`, { method: "POST" });
      const list = async () => (await runtimeRequest(`/v1/projects/${projectId}/extension-connections`)).json();

      expect((await configure(oldServer.url.origin, "old-canary")).status).toBe(200);
      writeExtension("project", server.url.origin);
      expect(
        (await runtimeRequest(`/v1/projects/${projectId}/extensions/${instanceId}/reload`, { method: "POST" })).status,
      ).toBe(200);
      expect((await configure(oldServer.url.origin, "wrong-canary")).status).toBe(400);
      expect((await check()).status).toBe(400);
      expect(await list()).toMatchObject({
        connections: [{ baseUrl: `${oldServer.url.origin}/`, configured: false, lastCheck: null }],
      });
      expect(received).toEqual([]);

      for (const token of ["token=old-format", "new-format"]) {
        expect((await configure(server.url.origin, token)).status).toBe(200);
        expect(await (await check()).json()).toMatchObject({ configured: true, lastCheck: { ok: true } });
      }
      expect((await configure(server.url.href)).status).toBe(200);
      expect(await list()).toMatchObject({ connections: [{ configured: true, baseUrl: server.url.href }] });
      expect(received).toEqual(["token=old-format", "token=new-format"]);
    } finally {
      await server.stop(true);
      await oldServer.stop(true);
    }
  },
);

describe("extension connection routes", () => {
  testConnection(
    "revokes a global sign-in only at its own origin",
    "global",
    async ({ connectionPath, instanceId, projectId, runtimeRequest, secrets }) => {
      const received: (string | null)[] = [];
      const server = Bun.serve({
        port: 0,
        fetch(request) {
          received.push(request.headers.get("authorization"));
          return Response.json({ ok: true });
        },
      });
      try {
        const origin = server.url.origin;
        const instancePath = `/v1/projects/${projectId}/extensions/${instanceId}`;
        const configure = (secret: string) =>
          runtimeRequest(connectionPath, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ baseUrl: origin, secret }),
          });
        const check = async () => (await runtimeRequest(`${connectionPath}/check`, { method: "POST" })).json();
        const revoke = (origin: string) => {
          const params = new URLSearchParams({ credentialScope: "all-projects", origin });
          return runtimeRequest(`${connectionPath}?${params}`, { method: "DELETE" });
        };

        const configured = await configure("global-canary");
        expect(configured.status).toBe(200);
        expect(await configured.json()).toMatchObject({ scope: "global", configured: true });
        expect(await check()).toMatchObject({ lastCheck: { ok: true, status: 200 } });
        const originOnly = new URLSearchParams({ origin });
        expect((await runtimeRequest(`${connectionPath}?${originOnly}`, { method: "DELETE" })).status).toBe(400);
        expect((await runtimeRequest(`${connectionPath}?credentialScope=project`, { method: "DELETE" })).status).toBe(
          400,
        );
        const wrongOrigin = await revoke("https://other.example.test");
        expect(await check()).toMatchObject({ lastCheck: { ok: true, status: 200 } });
        const revoked = await revoke(origin.toUpperCase());
        const record = await check();
        expect({
          wrongOrigin: wrongOrigin.status,
          revoked: revoked.status,
          configured: record.configured,
          lastCheck: record.lastCheck,
          received,
          secretRefs: (await secrets.listRefs()).length,
        }).toEqual({
          wrongOrigin: 400,
          revoked: 204,
          configured: false,
          lastCheck: null,
          received: ["Bearer global-canary", "Bearer global-canary"],
          secretRefs: 0,
        });
        expect((await revoke(origin)).status).toBe(204);

        expect((await configure("disconnect-canary")).status).toBe(200);
        expect(
          (await runtimeRequest(`${connectionPath}?credentialScope=all-projects`, { method: "DELETE" })).status,
        ).toBe(204);
        expect(await secrets.listRefs()).toEqual([]);
        expect((await configure("disabled-canary")).status).toBe(200);
        expect(
          (
            await runtimeRequest(instancePath, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: false }),
            })
          ).status,
        ).toBe(200);
        expect(
          (await runtimeRequest(`${connectionPath}?credentialScope=all-projects`, { method: "DELETE" })).status,
        ).toBe(400);
        expect(await secrets.listRefs()).toHaveLength(1);
        expect((await revoke(origin)).status).toBe(204);
        expect(await secrets.listRefs()).toEqual([]);
        expect(
          (
            await runtimeRequest(instancePath, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: true }),
            })
          ).status,
        ).toBe(200);
        expect((await configure("uninstalled-canary")).status).toBe(200);
        expect((await runtimeRequest(`${instancePath}?deleteUserData=true`, { method: "DELETE" })).status).toBe(204);
        expect(await secrets.listRefs()).toHaveLength(1);
        expect((await revoke(origin)).status).toBe(204);
        expect(await secrets.listRefs()).toEqual([]);
      } finally {
        server.stop(true);
      }
    },
  );

  testConnection(
    "stores credentials outside API records and injects them into allowed requests",
    "project",
    async ({ created, projectId, instanceId, connectionPath, runtimeRequest, secrets }) => {
      const received: (string | null)[] = [];
      const remote = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
          received.push(request.headers.get("authorization"));
          return Response.json({ id: "remote-1" });
        },
      });
      const firstOrigin = remote.url.origin;
      try {
        const configured = await runtimeRequest(connectionPath, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ baseUrl: firstOrigin, secret: "credential-canary" }),
        });
        expect(configured.status).toBe(200);
        expect(JSON.stringify(await configured.json())).not.toContain("credential-canary");

        const listed = await runtimeRequest(`/v1/projects/${projectId}/extension-connections`);
        expect(listed.status).toBe(200);
        expect(JSON.stringify(await listed.json())).not.toContain("credential-canary");

        const check = await runtimeRequest(`${connectionPath}/check`, { method: "POST" });
        expect(check.status).toBe(200);
        expect(await check.json()).toMatchObject({ lastCheck: { ok: true, status: 200, error: null } });

        const response = await created.deps.extensionConnectionService.request({
          projectId,
          extensionId: "pstdio.connection-test",
          connectionId: "control-plane",
          input: { method: "GET", path: "/v1/workspaces/remote-1" },
        });
        expect(response.body).toEqual({ id: "remote-1" });
        expect(received).toEqual(["Bearer credential-canary", "Bearer credential-canary"]);
      } finally {
        await remote.stop(true);
      }
      const checked = await runtimeRequest(`/v1/projects/${projectId}/extension-connections`);
      expect(await checked.json()).toMatchObject({
        connections: [{ lastCheck: { ok: true, status: 200, error: null } }],
      });

      const otherOrigin = "https://other.example.test";
      const configure = (baseUrl: string, secret?: string) =>
        runtimeRequest(connectionPath, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ baseUrl, secret }),
        });
      const revoke = (origin?: string) => {
        const params = new URLSearchParams({ credentialScope: "all-projects" });
        if (origin) params.set("origin", origin);
        return runtimeRequest(`${connectionPath}?${params}`, { method: "DELETE" });
      };
      expect((await configure(otherOrigin, "other-credential")).status).toBe(200);
      expect((await runtimeRequest(connectionPath, { method: "DELETE" })).status).toBe(204);
      expect(await secrets.listRefs()).toHaveLength(2);
      expect(await (await runtimeRequest(`/v1/projects/${projectId}/extension-connections`)).json()).toEqual({
        connections: [],
        savedSignIns: [firstOrigin, otherOrigin].map((origin) => ({
          extensionId: "pstdio.connection-test",
          connectionId: "control-plane",
          origin,
          signInScope: "shared",
        })),
      });
      const ambiguous = await revoke();
      const explicit = await revoke(firstOrigin.toUpperCase());
      expect({
        ambiguous: ambiguous.status,
        explicit: explicit.status,
        remaining: (await secrets.listRefs()).length,
      }).toEqual({
        ambiguous: 400,
        explicit: 204,
        remaining: 1,
      });

      expect((await configure(firstOrigin)).status).toBe(400);
      expect((await configure(otherOrigin)).status).toBe(200);
      expect((await revoke(`${otherOrigin}/api`)).status).toBe(400);
      expect((await revoke(firstOrigin)).status).toBe(204);
      const stillConfigured = await runtimeRequest(`/v1/projects/${projectId}/extension-connections`);
      expect(await stillConfigured.json()).toMatchObject({
        connections: [{ baseUrl: `${otherOrigin}/`, configured: true }],
      });
      expect((await runtimeRequest(connectionPath, { method: "DELETE" })).status).toBe(204);
      expect((await revoke()).status).toBe(204);
      expect(await secrets.listRefs()).toEqual([]);
      expect((await revoke()).status).toBe(204);

      expect((await configure(firstOrigin, "disabled-credential")).status).toBe(200);
      expect((await configure(otherOrigin, "uninstalled-credential")).status).toBe(200);
      const instancePath = `/v1/projects/${projectId}/extensions/${instanceId}`;
      const disabled = await runtimeRequest(instancePath, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(disabled.status).toBe(200);
      expect(await (await runtimeRequest(`/v1/projects/${projectId}/extension-connections`)).json()).toMatchObject({
        connections: [],
      });
      expect(await secrets.listRefs()).toHaveLength(2);
      expect((await revoke(firstOrigin)).status).toBe(204);
      expect(await secrets.listRefs()).toHaveLength(1);
      expect((await runtimeRequest(`${instancePath}?deleteUserData=true`, { method: "DELETE" })).status).toBe(204);
      expect(await secrets.listRefs()).toHaveLength(1);
      expect((await revoke(otherOrigin)).status).toBe(204);
      expect(await secrets.listRefs()).toEqual([]);
    },
  );
});
