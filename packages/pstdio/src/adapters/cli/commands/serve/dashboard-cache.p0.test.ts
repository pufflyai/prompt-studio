import { expect, test } from "bun:test";
import { createServeApp } from "./serve-app";

test("content-hashed dashboard scripts and styles stay cacheable across reloads while mutable files do not", async () => {
  const paths = ["index.html", "assets/index-Abc123_x.js", "assets/index-Abc123_x.css", "config.js"];
  let captured: NonNullable<Parameters<typeof Bun.serve>[0]["fetch"]> | undefined;
  const serveApp = createServeApp({
    createApp: async () => ({ app: { fetch: () => new Response("API") }, close: async () => {} }),
    injectConfig: (html) => html,
    isCompiledBinary: () => false,
    loadEmbeddedAssets: () => new Map(),
    loadFilesystemAssets: () => new Map(paths.map((path) => [path, new Blob(["content"])])),
    resolveMimeType: (path) => (path.endsWith("html") ? "text/html" : "text/javascript"),
    serve: (options) => {
      captured = options.fetch;
      return {} as ReturnType<typeof Bun.serve>;
    },
    standaloneToken: () => undefined,
    onSignal: () => {},
    offSignal: () => {},
    onFatal: () => {},
    offFatal: () => {},
    log: () => {},
  });
  await serveApp({ port: 19840, host: "localhost" });
  const server = {} as Bun.Server<undefined>;
  for (const path of paths) {
    const response = (await captured!.call(server, new Request(`http://localhost:19840/${path}`), server)) as Response;
    if (path.startsWith("assets/"))
      expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    else expect(response.headers.get("cache-control") ?? "").not.toContain("immutable");
  }
});
