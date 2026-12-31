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
  [
    ...workspaceStarters(root),
    { name: "files", dir: "extensions/pstdio-files" },
    { name: "workspaces", dir: "extensions/pstdio-workspaces" },
  ].map(({ dir, name }) => ({ source: `${root}/${dir}`, installName: name, skipInstall: true })),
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

const framePrefix = "/.pc/frames/";
const webviewPrefix = "/v1/extensions/webviews/";

// Only the controller's read-only frame route may forward an opaque Origin.
// The API verifies the signed scope on every request, including relative files.
async function frame(request: Request, url: URL) {
  const origin = request.headers.get("origin");
  if (
    (origin !== null && origin !== "null") ||
    !["GET", "HEAD"].includes(request.method) ||
    request.headers.has("upgrade")
  )
    return new Response("Invalid frame request", { status: 403 });
  const path = url.pathname.slice(framePrefix.length);
  const scope = path.split("/", 1)[0];
  if (!scope || !/^[\w-]{43}$/.test(scope)) return new Response("Invalid frame scope", { status: 403 });
  url.pathname = webviewPrefix + path;
  const response = await app.fetch(
    new Request(url, {
      method: request.method,
      headers: request.headers,
      signal: request.signal,
    }),
  );
  const headers = new Headers(response.headers);
  headers.append("content-security-policy", "sandbox allow-scripts allow-forms allow-popups");
  const location = headers.get("location");
  if (location?.startsWith(`${webviewPrefix + scope}/`))
    headers.set("location", framePrefix + location.slice(webviewPrefix.length));
  else headers.delete("location");
  const body =
    tour && request.method === "GET" && response.ok && webviewRuntime.test(url.pathname)
      ? addTracker(await response.text(), tour.frame)
      : response.body;
  return new Response(body, { status: response.status, headers });
}

Bun.serve({
  hostname: "127.0.0.1",
  port,
  websocket: apiWebSocket,
  idleTimeout: 0,
  async fetch(request, server) {
    const url = new URL(request.url);
    if (url.origin !== local) return new Response("Invalid host", { status: 403 });
    if (url.pathname.startsWith(framePrefix)) return frame(request, url);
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
      return app.fetch(new Request(request, { headers }), server);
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
