import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";

// PocketCoder authenticates the controller relay. Both the relay target and Hermes bind to loopback.
const home = process.env.HERMES_HOME ?? "/workspace/hermes";
await mkdir(home, { recursive: true, mode: 0o700 });
const token = crypto.randomUUID();
const model = process.env.HERMES_MODEL;
const endpoint = process.env.HERMES_MODEL_URL;
if (!model || !endpoint) throw new Error("Configure the Hermes template's model name and model endpoint.");
await cp("/opt/pstdio-hermes/skills", join(home, "skills", "pstdio"), { recursive: true });
const keyFile = process.env.HERMES_MODEL_KEY_FILE;
// The credential owner renews this file while Hermes is running. Resolve the bearer
// for each model request, including requests made partway through a long tool turn.
const modelRelay = keyFile
  ? Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path !== "/v1/chat/completions" || request.method !== "POST") return new Response(null, { status: 404 });
        const bearer = (await Bun.file(keyFile).text()).split("\n")[0]?.trim();
        if (!bearer) return new Response("Model credential unavailable", { status: 503 });
        return fetch(`${endpoint.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
          body: request.body,
          signal: request.signal,
          redirect: "error",
        });
      },
    })
  : undefined;
const modelConfig = {
  model: {
    default: model,
    provider: "custom",
    base_url: modelRelay ? `http://127.0.0.1:${modelRelay.port}/v1` : endpoint,
    api_key: "local",
  },
  platforms: { api_server: { enabled: true } },
};
await Bun.write(join(home, "config.yaml"), JSON.stringify(modelConfig));
const gateway = Bun.spawn(["/opt/hermes/.venv/bin/hermes", "gateway", "run"], {
  cwd: home,
  env: {
    ...process.env,
    HOME: home,
    HERMES_HOME: home,
    HERMES_WRITE_SAFE_ROOT: home,
    API_SERVER_ENABLED: "true",
    HERMES_GATEWAY_NO_SUPERVISE: "1",
    API_SERVER_HOST: "127.0.0.1",
    API_SERVER_PORT: "8642",
    API_SERVER_KEY: token,
  },
  stdin: "ignore",
  stdout: "inherit",
  stderr: "inherit",
});

const validCursor = (cursor: unknown) => typeof cursor === "number" && Number.isSafeInteger(cursor) && cursor >= 0;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 8643,
  idleTimeout: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    let path: string,
      method = request.method,
      body: string | undefined;
    if (method === "GET" && pathname === "/health") path = "/health";
    else if (method === "GET" && pathname === "/models") path = "/v1/models";
    else if (method === "POST" && pathname === "/runs") {
      path = "/v1/runs";
      body = await request.text();
    } else if (method === "POST" && (pathname === "/events" || pathname === "/stop")) {
      const input = await request.json().catch(() => null);
      if (typeof input?.run_id !== "string" || !/^[\w-]{1,128}$/.test(input.run_id))
        return new Response("Invalid run ID", { status: 400 });
      path = `/v1/runs/${input.run_id}${pathname}`;
      if (pathname === "/events") {
        method = "GET";
        if (validCursor(input.last_seq)) path += `?last_seq=${input.last_seq}`;
      }
    } else return new Response("Unknown Hermes route", { status: 404 });
    try {
      const response = await fetch(`http://127.0.0.1:8642${path}`, {
        method,
        headers,
        body,
        signal: request.signal,
        redirect: "error",
      });
      return new Response(response.body, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
      });
    } catch {
      return new Response("Hermes is unavailable", { status: 503 });
    }
  },
});
process.once("SIGTERM", () => gateway.kill("SIGTERM"));
const exitCode = await gateway.exited;
server.stop(true);
modelRelay?.stop(true);
process.exit(exitCode || 1);
