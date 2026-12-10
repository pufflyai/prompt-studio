import { expect, test } from "bun:test";
import { createPreviewWebviews } from "./preview-webviews";

test("preview forwards revision assets and stylesheet redirects without dashboard authority", async () => {
  const received: {
    method: string;
    path: string;
    cookie: string | null;
    authorization: string | null;
    origin: string | null;
  }[] = [];
  const base = `/v1/extensions/webviews/${"a".repeat(43)}/installed/view/revisions/prepared%3Arevision`;
  const upstream = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = new URL(request.url).pathname;
      received.push({
        method: request.method,
        path,
        cookie: request.headers.get("cookie"),
        authorization: request.headers.get("authorization"),
        origin: request.headers.get("origin"),
      });
      if (path.endsWith("redirect.js"))
        return new Response(null, { status: 307, headers: { location: "https://foreign.example/asset.js" } });
      if (path.endsWith("stylesheet"))
        return new Response(null, {
          status: 307,
          headers: { location: `${base}/assets/module.css`, "cache-control": "private, max-age=31536000, immutable" },
        });
      return new Response("published bytes", {
        headers: {
          "content-type": "application/javascript",
          "cache-control": "private, max-age=31536000, immutable",
          "access-control-allow-origin": "null",
        },
      });
    },
  });
  const config = { expiresAt: Date.now() + 60_000, origin: "https://preview.example.test" };
  const proxy = createPreviewWebviews(config, { upstream: upstream.url.origin, port: 0 });
  const request = (path: string, method = "GET", extra: Record<string, string> = {}) =>
    fetch(new URL(path, proxy.url), {
      method,
      headers: { host: "preview.example.test", ...extra },
      redirect: "manual",
    });
  try {
    const module = await request(`${base}/assets/module.js`, "GET", {
      origin: "null",
      cookie: "dashboard=secret",
      authorization: "Bearer secret",
    });
    expect(module.status).toBe(200);
    expect(await module.text()).toBe("published bytes");
    expect(module.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(received[0]).toMatchObject({ cookie: null, authorization: null, origin: "null" });
    expect((await request(`${base}/runtime`)).status).toBe(200);
    const stylesheet = await request(`${base}/stylesheet`);
    expect(stylesheet.status).toBe(307);
    expect(stylesheet.headers.get("location")).toBe(`${base}/assets/module.css`);
    expect((await request(`${base}/assets/module.js`, "HEAD")).status).toBe(200);
    expect((await request(`${base}/assets/redirect.js`)).status).toBe(502);
    expect((await request(base.replace(/\/revisions\/.+$/, "/runtime"))).status).toBe(200);
    const count = received.length;
    expect((await request(`${base}/runtime`, "POST")).status).toBe(405);
    expect((await request(`${base}/runtime`, "GET", { origin: "https://foreign.example" })).status).toBe(403);
    expect((await request(`${base}/runtime`, "GET", { host: "foreign.example" })).status).toBe(404);
    expect((await request("/v1/projects")).status).toBe(404);
    config.expiresAt = Date.now() - 1;
    expect((await request(`${base}/runtime`)).status).toBe(410);
    expect(received).toHaveLength(count);
  } finally {
    await proxy.stop();
    await upstream.stop(true);
  }
});
