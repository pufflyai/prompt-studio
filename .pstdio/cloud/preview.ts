// The workspace controller checks the preview grant and same-origin policy before
// forwarding to loopback. Keep this disposable standalone app inside that workspace.
import { apiWebSocket, createApp, resolveAppConfig } from "../../packages/pst-api/src/app";
import { workspaceStarters } from "../../packages/pst-extensions/src/distribution/starter-extensions";
import { tourAssets } from "./tour-assets";
import { addTour, addTracker, tourPath, webviewRuntime } from "./tour-html";

const tour = process.env.PSTDIO_PREVIEW_TOUR ? await tourAssets() : undefined;
const views = new URL(process.env.WORKSPACE_PREVIEW_ORIGIN!);
const port = Number(process.env.PORT);
const local = `http://127.0.0.1:${port}`;
const root = process.cwd();
const dist = `${root}/packages/pst-dashboard/dist`;
const assets = new Set(await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: dist, onlyFiles: true })));
if (!assets.has("index.html")) throw new Error("Build the dashboard before starting the preview.");
const html = (await Bun.file(`${dist}/index.html`).text()).replace(
  "<head>",
  '<head><meta name="pstdio-preview-assets">',
);
const dashboard = tour ? addTour(html) : html;
// Source previews use this checkout's starter tools, including unreleased host API changes.
process.env.PSTDIO_DEFAULT_EXTENSIONS ??= JSON.stringify(
  workspaceStarters(root).map(({ dir, name }) => ({ source: `${root}/${dir}`, installName: name, skipInstall: true })),
);
const { app, close } = await createApp({
  config: resolveAppConfig({ env: { ...process.env, PSTDIO_TERMINAL_ORIGINS: local } }),
  host: { kind: "standalone" },
});
const project = await app.request(`${local}/v1/projects`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    name: "Prompt Studio",
    initial_workspace: { provider_id: "pstdio.root", params: { path: root } },
  }),
});
if (!project.ok) {
  await close();
  throw new Error(`Could not open the preview checkout (HTTP ${project.status}).`);
}

function resolveStylesheet(method: string, url: URL, headers: Headers, response: Response) {
  // The preview parent rejects redirects. Resolve only the API's own stylesheet
  // alias within this exact webview grant, without making a network request.
  if (
    method === "GET" &&
    response.status === 307 &&
    /^\/v1\/extensions\/webviews\/[^/]+\/[^/]+\/[^/]+\/stylesheet$/.test(url.pathname)
  ) {
    const location = response.headers.get("location");
    const target = location && URL.parse(location, local);
    const prefix = url.pathname.replace(/\/stylesheet$/, "/assets/");
    if (target && target.origin === local && target.pathname.startsWith(prefix)) {
      return app.request(target.href, { headers });
    }
  }
  return response;
}

Bun.serve({
  hostname: "127.0.0.1",
  port,
  websocket: apiWebSocket,
  idleTimeout: 0,
  async fetch(request, server) {
    const url = new URL(request.url);
    if (url.origin !== local) return new Response("Invalid host", { status: 403 });
    const origin = request.headers.get("origin");
    const headers = new Headers(request.headers);
    if (origin) {
      const host = URL.parse(origin)?.hostname;
      if (!host) return new Response("Invalid origin", { status: 403 });
      if (
        origin !== `https://${host}` ||
        !/^[a-f0-9]{32}-web$/.test(host.split(".")[0]!) ||
        host.slice(host.indexOf(".") + 1) !== views.hostname
      )
        return new Response("Invalid origin", { status: 403 });
      headers.set("origin", local);
    } else if (!["GET", "HEAD"].includes(request.method) || headers.has("upgrade"))
      return new Response("Missing origin", { status: 403 });
    if (url.pathname.startsWith("/v1/") || url.pathname.startsWith("/runtime/") || url.pathname === "/readyz") {
      const response = await app.fetch(new Request(request, { headers }), server);
      if (tour && request.method === "GET" && response.ok && webviewRuntime.test(url.pathname)) {
        return new Response(addTracker(await response.text(), tour.frame), { headers: response.headers });
      }
      return resolveStylesheet(request.method, url, headers, response);
    }
    if (tour && url.pathname === tourPath)
      return new Response(tour.script, {
        headers: { "Content-Type": "text/javascript", "Cross-Origin-Resource-Policy": "same-origin" },
      });
    const asset = url.pathname.slice(1);
    if (!assets.has(asset) || asset === "index.html")
      return new Response(dashboard, { headers: { "Content-Type": "text/html;charset=utf-8" } });
    const file = asset;
    return new Response(Bun.file(`${dist}/${file}`), { headers: { "X-Content-Type-Options": "nosniff" } });
  },
});
