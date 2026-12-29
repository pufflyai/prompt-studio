// The workspace controller checks the preview grant and same-origin policy before
// forwarding to loopback. Keep this disposable standalone app inside that workspace.
import { apiWebSocket, createApp, resolveAppConfig } from "../../packages/pst-api/src/app";
import {
  workspaceExtensions,
  workspaceStarters,
} from "../../packages/pst-extensions/src/distribution/starter-extensions";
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
    // Tools this review opens.
    ...workspaceExtensions(root).filter(({ id }) =>
      ["pstdio.planner", "pstdio.notes", "pstdio.workspaces", "pstdio.pstdio-terminal"].includes(id),
    ),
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

// Sample data for this review only.
const { id: projectId } = (await project.json()) as { id: string };
const sample = async (command: string, params: Record<string, unknown>) => {
  for (let attempt = 0; ; attempt++) {
    const reply = await app.request(`${local}/v1/projects/${projectId}/extensions/commands/${command}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ params }),
    });
    const body = await reply.json().catch(() => undefined);
    if (reply.ok) return body?.value ?? body?.outcome?.value ?? body;
    if (attempt >= 60)
      throw new Error(`Could not add sample data with ${command} (HTTP ${reply.status}): ${JSON.stringify(body)}`);
    await Bun.sleep(1000);
  }
};
const release = await sample("pstdio.planner.command.create-ticket", {
  content:
    "# Ship the release\n\nEverything that has to be done before people can install it.\n\n- Read the notes once more\n- Publish the packages",
  status: "Todo",
});
await sample("pstdio.planner.command.create-ticket", {
  content: "# Write the release notes\n\nOne page, for users.",
  parent: release.id,
});
await sample("pstdio.planner.command.create-ticket", {
  content: "# Fix the slow start\n\nThe first page takes too long.",
  status: "In Progress",
});
await sample("pstdio.notes.command.notes.create", { title: "Ideas for the release" });
await sample("pstdio.notes.command.notes.create", { title: "Questions from users" });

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
      // Bun upgrades only the request it received, not this copy with the local origin.
      return app.fetch(new Request(request, { headers }), {
        upgrade: (_: Request, options: { data: never }) => server.upgrade(request, options),
      });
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
