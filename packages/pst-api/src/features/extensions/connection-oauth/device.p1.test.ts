import { expect, test } from "bun:test";
import { startExtensionOAuthResponseSchema } from "pst-api-contracts";
import { createDb, createExtensionConnectionsDBService, createProjectsDBService } from "pst-db";
import { createMemoryConnectionSecretStore } from "../connection-secret-store";
import { createExtensionConnectionService, createExtensionConnectionsApi } from "../extension-connection-service";

test("device sign-in keeps credentials in the host, respects polling and cancels pending requests", async () => {
  let now = Date.now(),
    polls = 0,
    refreshes = 0;
  let outcome = "authorization_pending";
  let verification = "/verify";
  const provider = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, server) {
      const path = new URL(request.url).pathname;
      if (path === "/read")
        return Response.json({
          ok:
            request.headers.get("authorization") === "Bearer renewed-secret" &&
            !request.headers.has("x-forwarded-host"),
        });
      const form = new URLSearchParams(await request.text());
      if (
        form.get("client_id") !== "public-id" ||
        form.has("client_secret") ||
        request.headers.get("accept") !== "application/json"
      )
        return new Response(null, { status: 400 });
      if (path === "/device")
        return Response.json({
          verification_uri: new URL(verification, server.url),
          device_code: "private-device-canary",
          user_code: "ABC-123",
          expires_in: 900,
          interval: 5,
        });
      if (form.get("grant_type") === "refresh_token" && form.get("refresh_token") === "private-refresh") {
        refreshes++;
        return Response.json({ access_token: "renewed-secret", token_type: "bearer", expires_in: 3600 });
      }
      if (
        form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:device_code" ||
        form.get("device_code") !== "private-device-canary"
      )
        return new Response(null, { status: 400 });
      polls++;
      if (outcome === "expires_during_poll") {
        now += 1000;
        return Response.json({ error: "authorization_pending" });
      }
      if (outcome === "malformed") return new Response("{");
      if (outcome) return Response.json({ error: outcome });
      return Response.json({
        access_token: "private-access",
        refresh_token: "private-refresh",
        token_type: "bearer",
        expires_in: 1,
        scope: "",
      });
    },
  });
  const db = await createDb({ path: ":memory:" });
  try {
    const named = { projectId: "project-a", extensionId: "test.service", connectionId: "example" };
    await createProjectsDBService(db.db).create({ id: named.projectId, name: "Project A" });
    const secretStore = createMemoryConnectionSecretStore();
    const origin = provider.url.origin;
    let baseUrl = origin;
    let setupUrl: string | undefined;
    let flow: "device" | undefined = "device";
    let revocationEndpoint: string | undefined;
    const service = createExtensionConnectionService({
      connectionsDBService: createExtensionConnectionsDBService(db.db),
      secretStore,
      fetch: Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          if (String(input) === `${origin}/token` && outcome === "broken_body") {
            polls++;
            return new Response(
              new ReadableStream({
                pull(controller) {
                  controller.error(new Error("Connection reset after headers"));
                },
              }),
            );
          }
          return fetch(input, init);
        },
        { preconnect: fetch.preconnect },
      ),
      now: () => now,
      getContribution: async () => ({
        id: "example",
        label: "Example",
        ref: { id: "example", kind: "connection" },
        transport: "http",
        auth: {
          type: "oauth",
          flow,
          setupUrl,
          baseUrl,
          revocationEndpoint,
          clientId: "public-id",
          authorizationEndpoint: `${origin}/device`,
          tokenEndpoint: `${origin}/token`,
        },
        allowedMethods: ["GET"],
        allowedPathPrefixes: ["/read"],
      }),
    });
    const api = createExtensionConnectionsApi(service, named);
    const start = async () =>
      startExtensionOAuthResponseSchema.parse(await service.oauth.start(named, "http://localhost/callback"));
    const status = () => service.oauth.status(named);
    baseUrl = "http://127.0.0.1:1";
    await expect(start()).rejects.toThrow("origin");
    baseUrl = origin;
    revocationEndpoint = "https://unrelated.example/revoke";
    await expect(start()).rejects.toThrow("origin");
    revocationEndpoint = undefined;
    const first = await start();
    expect(first).toMatchObject({
      authorizationUrl: `${origin}/verify`,
      userCode: "ABC-123",
      attemptId: expect.any(String),
    });
    expect(await status()).toEqual({ status: "authorizing", attemptId: first.attemptId });
    const replacement = await start();
    expect(replacement.attemptId).not.toBe(first.attemptId);
    expect(await status()).toEqual({ status: "authorizing", attemptId: replacement.attemptId });
    expect(await api.oauthStatus("example")).toEqual({ status: "authorizing" });
    expect(polls).toBe(0);
    now += 5000;
    await Promise.all([status(), status()]);
    expect(polls).toBe(1);
    outcome = "slow_down";
    now += 5000;
    await status();
    outcome = "";
    now += 5000;
    await status();
    expect(polls).toBe(2);
    now += 5000;
    expect(await status()).toMatchObject({ status: "connected" });
    expect(JSON.stringify(await api.oauthStatus("example"))).not.toContain("private");
    setupUrl = `${origin}/settings`;
    expect((await status()).status).toBe("connected");
    flow = undefined;
    expect((await status()).status).toBe("reconnect_required");
    flow = "device";
    setupUrl = `${origin}/new-settings`;
    now += 2000;
    expect(
      (
        await api.request("example", {
          method: "GET",
          path: "/read",
          headers: { "x-forwarded-host": "untrusted.invalid" },
        })
      ).body,
    ).toEqual({ ok: true });
    expect(refreshes).toBe(1);
    await service.oauth.disconnect(named);
    await start();
    await service.oauth.disconnect(named);
    now += 5000;
    expect(await status()).toEqual({ status: "disconnected" });
    expect(polls).toBe(3);
    outcome = "access_denied";
    await start();
    now += 5000;
    expect(await status()).toEqual({ status: "disconnected", authorizationFailed: true });
    await start();
    now += 901000;
    expect((await status()).status).toBe("disconnected");
    expect(polls).toBe(4);
    outcome = "broken_body";
    const interrupted = await start();
    now += 5000;
    expect(await status()).toEqual({ status: "authorizing", attemptId: interrupted.attemptId });
    expect(polls).toBe(5);
    outcome = "";
    now += 9999;
    expect(await status()).toEqual({ status: "authorizing", attemptId: interrupted.attemptId });
    expect(polls).toBe(5);
    now++;
    expect(await status()).toMatchObject({ status: "connected" });
    await service.oauth.disconnect(named);
    outcome = "malformed";
    await start();
    now += 5000;
    expect(await status()).toEqual({ status: "disconnected", authorizationFailed: true });
    outcome = "expires_during_poll";
    await start();
    now += 899000;
    expect(await status()).toEqual({ status: "disconnected" });
    verification = "https://another.example/verify";
    await expect(start()).rejects.toThrow();
    expect(await secretStore.listRefs()).toEqual([]);
  } finally {
    await provider.stop(true);
    await db.close();
  }
}, 60000);
