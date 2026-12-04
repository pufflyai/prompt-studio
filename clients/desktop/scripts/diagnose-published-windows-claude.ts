import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { startHarnessModelFixture } from "../../../packages/e2e/src/packaged/packaged-harness-model.fixture";

assert.equal(process.platform, "win32");
assert.ok(process.env.CI);
const version = "0.50.1";
const root = join(process.env.LOCALAPPDATA!, "PromptStudio");
const launcher = join(root, "Prompt Studio.exe");
const sidecar = join(root, `app-${version}`, "resources", "bin", "pstdio.exe");
assert.ok(
  existsSync(launcher) && existsSync(sidecar),
  "Published Setup did not create an installed launcher and runtime",
);
assert.equal(Bun.spawnSync([sidecar, "--version"]).stdout.toString().trim(), version);

const profile = process.env.CLAUDE_SMOKE_PROFILE ?? "default";
assert.ok(["default", "default-home", "claude-only"].includes(profile));
const usesDefaultHome = profile === "default-home";
const home = usesDefaultHome
  ? join(process.env.HOME?.trim() || homedir(), ".pstdio")
  : mkdtempSync(join(tmpdir(), "pstdio-claude-cold-"));
if (usesDefaultHome) assert.ok(!existsSync(home), "The default Prompt Studio home is already present");
const evidence = resolve(import.meta.dirname, "../test-results/published-windows-claude");
mkdirSync(evidence, { recursive: true });
const report: Record<string, unknown> = { version, profile, platform: process.platform, arch: process.arch };
const record = (key: string, value: unknown) => {
  report[key] = value;
  writeFileSync(join(evidence, "result.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${key}: ${JSON.stringify(value)}`);
};

const git = Bun.which("git");
assert.ok(git, "Windows runner must supply Git");
const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
const gitRoot = dirname(dirname(git));
const path =
  profile !== "claude-only"
    ? process.env.PATH!
    : [dirname(git), join(gitRoot, "bin"), join(gitRoot, "usr", "bin"), join(systemRoot, "System32"), systemRoot].join(
        delimiter,
      );
assert.equal(Bun.which("claude", { PATH: path }), null, "Claude already exists on PATH");
if (profile === "claude-only")
  assert.equal(Bun.which("node", { PATH: path }), null, "Node leaked into the isolated application PATH");
record("globalClaudeBefore", false);
record("globalNodeOnAppPath", !!Bun.which("node", { PATH: path }));

const fixture = startHarnessModelFixture();
const env: NodeJS.ProcessEnv = {
  ...process.env,
  ...fixture.env,
  PATH: path,
  PSTDIO_HOME: home,
  PSTDIO_LOG_PATH: join(home, "runtime.jsonl"),
  PSTDIO_LOG_LEVEL: "info",
  CLAUDE_CONFIG_DIR: join(home, "claude-config"),
};
if (usesDefaultHome) delete env.PSTDIO_HOME;
delete env.PSTDIO_DEFAULT_EXTENSIONS;
if (profile === "claude-only") env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
delete env.PSTDIO_EXTENSION_RELEASE_REF;
delete env.ELECTRON_RUN_AS_NODE;
const agent = "pstdio.harness-claude-code.harness.claude-code";
const extensionId = "pstdio.harness-claude-code";

const waitFor = async <T>(description: string, ms: number, probe: () => T | undefined | Promise<T | undefined>) => {
  const deadline = performance.now() + ms;
  do {
    const result = await probe();
    if (result !== undefined) return result;
    await Bun.sleep(200);
  } while (performance.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
};

const checkMounted = (debugUrl: string) =>
  new Promise<boolean>((resolve) => {
    const socket = new WebSocket(debugUrl);
    const settle = (ready: boolean) => {
      clearTimeout(deadline);
      socket.close();
      resolve(ready);
    };
    const deadline = setTimeout(() => settle(false), 2_000);
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: {
            expression: "Boolean(document.querySelector('#root')?.firstElementChild)",
            returnByValue: true,
          },
        }),
      );
    socket.onmessage = ({ data }) => {
      const reply = JSON.parse(String(data)) as { id?: number; result?: { result?: { value?: boolean } } };
      if (reply.id === 1) settle(reply.result?.result?.value === true);
    };
    socket.onerror = () => settle(false);
  });

type Descriptor = { origin: string; token: string; appVersion: string };
const readDescriptor = () => {
  try {
    return JSON.parse(readFileSync(join(home, "runtime.json"), "utf8")) as Descriptor;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return undefined;
    throw error;
  }
};
const findNativeClaude = () => {
  return [
    ...new Bun.Glob("**/@anthropic-ai/claude-code-win32-x64/claude.exe").scanSync({
      cwd: home,
      absolute: true,
      dot: true,
    }),
  ];
};
const privateVersion = async () => {
  for (const executable of findNativeClaude()) {
    const result = Bun.spawn([executable, "--version"], { env, stdout: "pipe", stderr: "ignore" });
    const kill = setTimeout(() => result.kill(), 15_000);
    try {
      const [code, output] = await Promise.all([result.exited, new Response(result.stdout).text()]);
      if (code === 0) return output.trim();
    } finally {
      clearTimeout(kill);
    }
  }
};

try {
  const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = reservation.port;
  await reservation.stop(true);
  const child = Bun.spawn([launcher, `--remote-debugging-port=${port}`, `--user-data-dir=${join(home, "desktop")}`], {
    env,
    windowsHide: true,
    stdout: "ignore",
    stderr: "ignore",
  });
  assert.equal(await child.exited, 0, "Installed Squirrel launcher failed");
  const runtime = await waitFor("installed desktop runtime", 150_000, readDescriptor);
  assert.equal(runtime.appVersion, version);
  const origin = new URL(runtime.origin);
  assert.equal(origin.protocol, "http:");
  assert.equal(origin.hostname, "127.0.0.1");
  await waitFor("installed desktop workbench", 45_000, async () => {
    try {
      const result = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2_000) });
      const pages = (await result.json()) as { url: string; webSocketDebuggerUrl?: string }[];
      const page = pages.find(({ url }) => url.startsWith(runtime.origin));
      if (!page) return undefined;
      if (!usesDefaultHome) return true;
      return page.webSocketDebuggerUrl && (await checkMounted(page.webSocketDebuggerUrl)) ? true : undefined;
    } catch {
      return undefined;
    }
  });
  record("installedDesktop", true);

  const request = async <T>(route: string, body?: object): Promise<T> => {
    const response = await fetch(new URL(route, origin), {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${runtime.token}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(260_000),
    }).catch((error: unknown) => {
      throw new Error(
        `${body ? "POST" : "GET"} ${route} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    if (!response.ok) throw new Error(`${route} returned ${response.status}: ${await response.text()}`);
    return response.json() as Promise<T>;
  };
  const folder = join(home, "Empty Claude project");
  mkdirSync(folder);
  record("phase", "create fresh project");
  const project = await request<{ id: string; extension_warnings?: unknown[] }>("/v1/projects", {
    initial_workspace: { provider_id: "pstdio.root", params: { path: folder } },
  });
  assert.deepEqual(project.extension_warnings ?? [], []);
  const projectRoute = `/v1/projects/${encodeURIComponent(project.id)}`;
  const catalog = async () =>
    (
      await request<{ extensions: { id: string; installName: string; enabled: boolean; version: string }[] }>(
        `${projectRoute}/extensions`,
      )
    ).extensions.find((item) => item.installName === "harness-claude-code");
  const initial = await catalog();
  if (!initial?.enabled) {
    record("phase", "install Claude from catalog");
    await request(`${projectRoute}/extensions/install`, { source: { kind: "catalog", name: "harness-claude-code" } });
  }
  const installed = await catalog();
  assert.ok(installed?.enabled, "Claude harness is not enabled after catalog installation");
  record("harness", { id: extensionId, version: installed.version, enabled: installed.enabled });
  record("privateExecutableBeforeAvailability", findNativeClaude().length > 0);
  record("phase", "check Claude first-use availability");
  const availabilityRoute = `/v1/agents/availability?agent=${encodeURIComponent(agent)}&projectId=${encodeURIComponent(project.id)}`;
  const checkAvailability = () => request<{ type: string; reason?: string }>(availabilityRoute);
  const first = await checkAvailability();
  record("firstAvailability", first);
  let availability = first;
  if (first.type !== "INSTALLED") {
    await Bun.sleep(2_000);
    availability = await checkAvailability();
    record("availabilityOnSameRuntimeRecheck", availability);
  }
  const cliVersion = await privateVersion();
  record("privateCliVersion", cliVersion ?? null);
  assert.match(cliVersion ?? "", /^\d+\.\d+\.\d+.*Claude Code/i, "Private Claude executable did not run");
  assert.equal(availability.type, "INSTALLED", availability.reason);
  record("phase", "list Claude models");
  const models = await request<{ items: unknown[] }>(
    `/v1/agents/${encodeURIComponent(agent)}/models/query?projectId=${encodeURIComponent(project.id)}`,
  );
  assert.ok(models.items.length > 0, "Claude returned no model choices");
  record("modelChoices", models.items.length);
  const prompt = "Reply with the configured smoke-test message.";
  record("phase", "start real Claude session");
  const { id } = await request<{ id: string }>("/v1/sessions", {
    title: "Fresh Windows Claude smoke test",
    project_id: project.id,
    agent,
    prompt,
  });
  const sessionRoute = `/v1/sessions/${encodeURIComponent(id)}`;
  const expected = fixture.reply("claude", 1);
  await waitFor("the real Claude CLI to return the loopback provider's first reply", 90_000, async () => {
    const session = await request<{ status: string; agent_session_id: string | null }>(sessionRoute);
    if (session.status === "failed") {
      throw new Error(`Claude session failed: ${JSON.stringify(await request(`${sessionRoute}/conversation`))}`);
    }
    if (session.status !== "completed") return;
    const { messages } = await request<{ messages: { role: string; parts: { text?: string }[] }[] }>(
      `${sessionRoute}/conversation`,
    );
    if (!messages.some(({ role, parts }) => role === "assistant" && parts.some(({ text }) => text === expected)))
      return;
    assert.ok(session.agent_session_id, "Harness returned no native session ID");
    return true;
  });
  record("realClaudeCliReturnedFixtureReply", true);
} catch (error) {
  record("failure", error instanceof Error ? error.message : String(error));
  const accepted = join(home, "cache", "extension-revisions", "accepted");
  if (existsSync(accepted)) {
    const revision = readdirSync(accepted)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(join(accepted, name), "utf8")))
      .find((entry) => entry.manifest?.id === extensionId);
    if (revision) record("acceptedClaudeRevision", { prebuiltRelease: !!revision.prebuiltRelease });
  }
  throw error;
} finally {
  const log = join(home, "runtime.jsonl");
  if (existsSync(log)) {
    const phases = readFileSync(log, "utf8")
      .split("\n")
      .flatMap((line) => {
        try {
          const { time, event, phase, state, extension, installName, durationMs, code } = JSON.parse(line);
          return [{ time, event, phase, state, extension, installName, durationMs, code }];
        } catch {
          return [];
        }
      });
    writeFileSync(join(evidence, "runtime-phases.json"), `${JSON.stringify(phases, null, 2)}\n`);
  }
  if (readDescriptor()) {
    const close = Bun.spawn([sidecar, "close", "--force"], { env, stdout: "ignore", stderr: "ignore" });
    const kill = setTimeout(() => close.kill(), 15_000);
    try {
      await close.exited;
    } finally {
      clearTimeout(kill);
    }
  }
  fixture.close();
}
