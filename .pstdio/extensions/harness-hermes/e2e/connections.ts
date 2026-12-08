import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { openSupervisor } from "./browser";
import { startController } from "./controller";
import { startTestModel, waitingModels } from "./model";

const ext = resolve(import.meta.dir, "..");
const scratch = await mkdtemp("/workspace/hermes-live-");
const project = join(scratch, "project");
const model = startTestModel();
const hostIp = Object.values(networkInterfaces())
  .flat()
  .find((i) => i && i.family === "IPv4" && !i.internal)?.address;
assert(hostIp);
const portProbe = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const apiPort = portProbe.port;
portProbe.stop();
const api = `http://127.0.0.1:${apiPort}`;
let apiKey: string = crypto.randomUUID();
const key = crypto.randomUUID();
const env = {
  ...process.env,
  HOME: scratch,
  PSTDIO_HOME: join(scratch, "pstdio"),
  PSTDIO_API_URL: api,
  PSTDIO_API_TOKEN: apiKey,
  NODE_EXTRA_CA_CERTS: join(scratch, "cert.pem"),
  PSTDIO_DEFAULT_EXTENSIONS: "[]",
  PSTDIO_EXTENSION_WEBVIEW_BUILDS: "1",
};
const image = "nousresearch/hermes-agent@sha256:ef0650d523ee1b5ab32c779acabc446d9936869a9932591553688a62bcf0c42f";
const cli = process.env.HERMES_E2E_PST ?? "/workspace/hermes-e2e/cli/node_modules/@pstdio/cli-linux-x64/bin/pstdio";
const errors: unknown[] = [];
const containers: string[] = [];
let server: ReturnType<typeof Bun.spawn> | undefined;
let controller: Awaited<ReturnType<typeof startController>> | undefined;
let tls: ReturnType<typeof Bun.serve> | undefined;
let projectId: string;
const ticketTitle = `Release-check-${crypto.randomUUID()}`;
let dashboard: Awaited<ReturnType<typeof openSupervisor>>;
async function command(command: string[], cwd = project) {
  const child = Bun.spawn(command, { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code)
    throw new Error(
      `${command[1]} exited ${code}: ${err.slice(-2000)} ${out.slice(-1000)}`
        .replaceAll(apiKey, "[redacted]")
        .replaceAll(key, "[redacted]"),
    );
  return command[0] === "docker" && command[1] === "logs" ? out + err : out.trim();
}
const pst = (...args: string[]) => command([cli, ...args]);
const hermes = (...args: string[]) => pst("pstdio.harness-hermes", ...args);
async function waitReady(label: string, predicate: () => Promise<boolean>, timeout = 100_000) {
  const deadline = Date.now() + timeout;
  do {
    if (await predicate().catch(() => false)) return;
    await Bun.sleep(700);
  } while (Date.now() < deadline);
  throw new Error(`${label} did not become ready.`);
}
async function configure(id: string, url: string, secret: string) {
  const response = await fetch(`${api}/v1/projects/${projectId}/extension-connections/pstdio.harness-hermes/${id}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ baseUrl: url, secret }),
  });
  if (!response.ok) throw new Error(`Connection setup: ${response.status} ${await response.text()}`);
}
async function startGateway(name: string, port: number) {
  const container = `hermes-${name}-${crypto.randomUUID()}`;
  containers.push(container);
  const config = JSON.stringify({
    model: {
      provider: "custom",
      default: `${name}-e2e`,
      base_url: `http://host.docker.internal:${model.port}/v1`,
      api_key: "test-model",
    },
    platforms: { api_server: { enabled: true } },
  });
  await command([
    "docker",
    "run",
    "-d",
    "--user",
    "hermes",
    "--name",
    container,
    "--add-host",
    "host.docker.internal:host-gateway",
    "-p",
    `127.0.0.1:${port}:8642`,
    "-e",
    "HERMES_HOME=/tmp/agent",
    "-e",
    "HERMES_GATEWAY_NO_SUPERVISE=1",
    "-e",
    "API_SERVER_ENABLED=true",
    "-e",
    "API_SERVER_HOST=0.0.0.0",
    "-e",
    `API_SERVER_KEY=${key}`,
    "-e",
    `FIXTURE_CONFIG=${config}`,
    "--entrypoint",
    "/bin/sh",
    image,
    "-ec",
    'mkdir -p "$HERMES_HOME"; echo "$FIXTURE_CONFIG" > "$HERMES_HOME/config.yaml"; exec /opt/hermes/.venv/bin/hermes gateway run',
  ]);
  const url = `http://127.0.0.1:${port}`;
  await waitReady(
    `${name} Hermes`,
    async () => (await fetch(`${url}/v1/models`, { headers: { Authorization: `Bearer ${key}` } })).ok,
    45_000,
  ).catch(async (error) => {
    const logs = await command(["docker", "logs", "--tail", "30", container]);
    throw new Error(`${String(error)} ${logs.replaceAll(key, "[redacted]")}`);
  });
  return url;
}
async function exercise(target: string, expected: string) {
  await dashboard.connect(
    { local: "Local Hermes", server: "Remote Hermes", cloud: "Prompt Studio Cloud" }[target] ?? target,
  );
  const connection = JSON.parse(await hermes("read"));
  assert.equal(connection.target, target);
  assert.equal(connection.slack, undefined, "A configured gateway must manage its own channels");
  await hermes("supervision", "configure", "--enabled", "true");
  try {
    await pst("pstdio.planner", "create-ticket", "--title", `Supervisor event for ${expected}`, "--status", "Todo");
    await waitReady(`${target} automatic supervision`, async () => {
      const page = JSON.parse(await hermes("read"));
      return page.activity.some((row: { body: string }) => row.body.includes(`${expected} checked ready tickets.`));
    });
  } finally {
    await hermes("supervision", "configure", "--enabled", "false");
  }
  const nonce = `hermes-${crypto.randomUUID()}`;
  const args = ["--conversation", `e2e-${nonce}`];
  const first = await hermes("ask", ...args, "--message", `Remember ${nonce}`);
  assert(first.includes(`${expected} remembers ${nonce}`), `${expected} first turn: ${first}`);
  const second = await hermes("ask", ...args, "--message", "What did I ask you to remember?");
  assert(second.includes(`${expected} remembers ${nonce}`), `${expected} follow-up: ${second}`);
  const activityNonce = `hermes-${crypto.randomUUID()}`;
  const post = JSON.parse(await hermes("activity", "post", "--message", `Remember ${activityNonce}`));
  await waitReady(`${target} Supervisor Activity reply`, async () => {
    const page = JSON.parse(await hermes("read"));
    return page.activity.some(
      (row: { replyToId: string; body: string }) =>
        row.replyToId === post.entryId && row.body.includes(`${expected} remembers ${activityNonce}`),
    );
  });
  const projectQuestion = JSON.parse(
    await hermes("activity", "post", "--message", "Which release-check ticket is on the project board?"),
  );
  await waitReady(`${target} project ticket context`, async () => {
    const page = JSON.parse(await hermes("read"));
    return page.activity.some(
      (row: { replyToId: string; body: string }) =>
        row.replyToId === projectQuestion.entryId && row.body.includes(ticketTitle),
    );
  });
  const sessionNonce = `hermes-${crypto.randomUUID()}`;
  const created = await pst(
    "sessions",
    "create",
    "--agent",
    "pstdio.harness-hermes.harness.hermes",
    "--prompt",
    `Remember ${sessionNonce}`,
  );
  const sessionId = /Created session ([\w-]+)/.exec(created)?.[1];
  assert(sessionId, created);
  const replied = async (count: number) => {
    const chat = JSON.parse(await pst("sessions", "export", "--id", sessionId));
    return (
      chat.messages.filter(
        (row: { role: string; parts: unknown[] }) =>
          row.role === "assistant" && JSON.stringify(row.parts).includes(`${expected} remembers ${sessionNonce}`),
      ).length >= count
    );
  };
  await waitReady(`${target} session`, () => replied(1));
  await pst("sessions", "follow-up", "--id", sessionId, "--prompt", "What did I ask you to remember?");
  await waitReady(`${target} session follow-up`, () => replied(2));
  await pst("sessions", "follow-up", "--id", sessionId, "--prompt", "Wait for the cancellation probe");
  await waitReady(`${target} running turn`, async () => waitingModels.has(expected));
  await pst("sessions", "stop", "--id", sessionId);
  await waitReady(`${target} cancellation`, async () =>
    /Status:\s+cancelled/i.test(await pst("sessions", "view", "--id", sessionId)),
  );
  console.log(
    `PASS ${target} · installed Supervisor · authenticated gateway · automatic supervision · Activity reply · session follow-up and cancellation`,
  );
}

try {
  await mkdir(project);
  await command(["git", "init", "-q"]);
  await command([
    "openssl",
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-keyout",
    join(scratch, "key.pem"),
    "-out",
    join(scratch, "cert.pem"),
    "-subj",
    "/CN=Hermes test",
    "-addext",
    `subjectAltName=IP:${hostIp}`,
  ]);
  const log = Bun.file(join(scratch, "host.log"));
  server = Bun.spawn(
    [cli, "serve", "--foreground", "--owner", "persistent", "--port", String(apiPort), "--host", "127.0.0.1"],
    {
      env,
      cwd: project,
      stdout: log,
      stderr: log,
    },
  );
  await waitReady("Prompt Studio", async () => (await fetch(`${api}/healthz`)).ok);
  const descriptor = await Bun.file(join(env.PSTDIO_HOME, "runtime.json")).json();
  assert.equal(descriptor.pid, server.pid);
  apiKey = descriptor.token;
  env.PSTDIO_API_TOKEN = apiKey;
  const repoExtension = join(project, ".pstdio/extensions/harness-hermes");
  await cp(ext, repoExtension, { recursive: true, filter: (path) => !path.endsWith("/node_modules") });
  // The scratch project has no monorepo dependency tree. Supply the same dependencies before discovery.
  await command(["bun", "install", "--frozen-lockfile", "--ignore-scripts", "--production"], repoExtension);
  await pst("projects", "create", "Hermes connection test", "--path", project);
  projectId = (await Bun.file(join(project, ".pstdio/config.json")).json()).project_id;
  const plannerPath = join(ext, "../../../extensions/pstdio-planner");
  await pst("extensions", "add", existsSync(plannerPath) ? plannerPath : "pstdio.planner");
  await pst("pstdio.planner", "create-ticket", "--title", ticketTitle, "--status", "Todo");
  await waitReady("repo-local Supervisor", async () => Boolean(JSON.parse(await hermes("read"))));
  await pst("extensions", "check");
  dashboard = await openSupervisor(api, apiKey, projectId);
  for (const target of (process.env.HERMES_E2E_TARGETS ?? "local,server,cloud").split(",")) {
    try {
      if (target === "local") {
        await configure("local", await startGateway("local", 18642), key);
        await exercise(target, "local-e2e");
      } else if (target === "server") {
        const upstream = await startGateway("remote", 18643);
        tls = Bun.serve({
          hostname: hostIp,
          port: 0,
          tls: { cert: Bun.file(env.NODE_EXTRA_CA_CERTS), key: Bun.file(join(scratch, "key.pem")) },
          fetch(request) {
            const url = new URL(request.url);
            return fetch(upstream + url.pathname + url.search, {
              method: request.method,
              headers: request.headers,
              body: request.body,
              signal: request.signal,
            });
          },
        });
        await configure("server", `https://${hostIp}:${tls.port}`, key);
        await exercise(target, "remote-e2e");
      } else {
        controller = await startController(scratch, model.port!);
        await configure("pocketcoder", controller.url, controller.key);
        const first = JSON.parse(await hermes("cloud", "deploy"));
        const retry = JSON.parse(await hermes("cloud", "deploy", "--version", "1.0.0"));
        assert.match(first.workspaceId, /^[0-9a-f-]{36}$/);
        assert.equal(retry.workspaceId, first.workspaceId);
        let last = "";
        const deadline = Date.now() + 180_000;
        for (;;) {
          const status = JSON.parse(await hermes("cloud", "status"));
          if (last !== status.state) {
            console.log("Cloud lifecycle", status.state, status.reason ?? "");
            last = status.state;
          }
          if (status.state === "ready") break;
          if (!["queued", "provisioning", "connected"].includes(status.state) || Date.now() > deadline)
            throw new Error(`Cloud deployment: ${JSON.stringify(status)}`);
          await Bun.sleep(1000);
        }
        await exercise(target, "cloud-e2e");
        await hermes("cloud", "stop");
        await waitReady("Cloud shutdown", async () => JSON.parse(await hermes("cloud", "status")).state === "stopped");
        console.log(`PASS cloud deployment, reconnect and shutdown · ${first.workspaceId}`);
      }
    } catch (error) {
      console.error(`FAIL ${target}`, String(error));
      errors.push(error);
    }
  }
  assert.equal(errors.length, 0, "Hermes connection failures");
} finally {
  if (controller) {
    await hermes("cloud", "stop").catch(() => {});
    await controller.close();
  }
  await dashboard?.close();
  server?.kill("SIGKILL");
  await server?.exited;
  tls?.stop(true);
  model.stop(true);
  for (const name of containers) await command(["docker", "rm", "-f", name]).catch(() => {});
  if (errors.length) {
    const logs = await Bun.file(join(scratch, "host.log"))
      .text()
      .catch(() => "");
    console.error(
      "Host diagnostics",
      logs
        .split("\n")
        .filter((l) => l.includes("failed") || l.includes("error"))
        .slice(-4)
        .map((l) => l.slice(0, 600).replaceAll(apiKey, "[redacted]").replaceAll(key, "[redacted]"))
        .join("\n"),
    );
  }
  await rm(scratch, { recursive: true, force: true });
}
