import { afterEach, expect, test } from "bun:test";
import { createServer, preview } from "vite";
import { createApiCredentialPlugin, createApiProxy } from "./vite-api-credential";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

test.each([
  "dev",
  "preview",
])("%s proxies signed webview assets without the API credential and refuses cross-origin API calls", async (mode) => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) =>
      Response.json({ origin: request.headers.get("origin"), authorization: request.headers.get("authorization") }),
  });
  cleanups.push(() => upstream.stop(true));
  const target = `http://127.0.0.1:${upstream.port}`;
  const config = {
    configFile: false as const,
    appType: "custom" as const,
    server: { host: "127.0.0.1", port: 0, hmr: false, proxy: createApiProxy(target, "api-token") },
    plugins: [createApiCredentialPlugin({ target, token: "api-token" })],
  };
  const dashboard = mode === "dev" ? await createServer(config) : await preview({ ...config, preview: config.server });
  cleanups.push(() => dashboard.close());
  if ("listen" in dashboard) await dashboard.listen();
  const address = dashboard.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("Dashboard has no port");
  const origin = `http://127.0.0.1:${address.port}`;

  const asset = await fetch(`${origin}/v1/extensions/webviews/signed/lab/viewport/assets/module.js`, {
    headers: { origin: "null" },
  });
  expect(asset.status).toBe(200);
  expect(await asset.json()).toEqual({ origin: "null", authorization: null });

  const api = await fetch(`${origin}/v1/projects/query`, { headers: { origin } });
  expect(api.status).toBe(200);
  expect(await api.json()).toEqual({ origin: null, authorization: "Bearer api-token" });

  for (const path of ["/v1/projects/query", "/v1/extensions/webviews-other", "/healthz"]) {
    const response = await fetch(`${origin}${path}`, { headers: { origin: "null" } });
    expect(response.status).toBe(403);
  }
});
