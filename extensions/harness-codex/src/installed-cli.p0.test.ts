import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { HarnessContext, JsonPatch, SessionMessage } from "@pstdio/sdk/extensions";
import { defaultSpawnProcess } from "./codex-process";
import { createCodexRuntime } from "./codex-runtime";
import { detectCodex } from "./detection";
import { discoverCodexModels } from "./models";

// Runs the harness against the Codex CLI on PATH. CI installs the minimum supported version and,
// before a release, the latest one. Nothing here needs a Codex login.
const enabled = process.env.INSTALLED_CLI_TESTS === "1";
const codexHome = mkdtempSync(join(tmpdir(), "codex-home-"));
const env = { CODEX_HOME: codexHome };
let spawns = 0;
const runtime = createCodexRuntime({
  spawnProcess: (...args) => {
    spawns++;
    return defaultSpawnProcess(...args);
  },
});
afterAll(async () => {
  await runtime.dispose();
  rmSync(codexHome, { recursive: true, force: true });
});

const run: HarnessContext["process"]["run"] = async (input) => {
  const [command, ...args] = input.command;
  const result = spawnSync(command, args, { encoding: "utf8", env: { ...process.env, ...input.env } });
  return { exitCode: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
};
const context = {
  process: { run, runOrThrow: run, spawnDetached: async () => ({ pid: 0 }) },
  logger: { warn: () => {}, info: () => {}, error: () => {} },
} as unknown as HarnessContext;
const events = () => {
  const messages: SessionMessage[] = [];
  return { getMessages: () => messages, push: (_patch: JsonPatch) => {} };
};

describe.if(enabled)("installed Codex CLI", () => {
  test("keeps host and workspace AGENTS.md discovery; public config cannot add a private file", async () => {
    const root = mkdtempSync(join(tmpdir(), "codex-instruction-discovery-"));
    const home = join(root, "native-home");
    const project = join(root, "project");
    const cwd = join(project, "nested");
    const privateFile = join(root, "private", "AGENTS.md");
    for (const dir of [home, cwd, join(project, ".git"), join(root, "private")]) mkdirSync(dir, { recursive: true });
    const sources = [join(home, "AGENTS.md"), join(project, "AGENTS.md"), join(cwd, "AGENTS.md")];
    for (const path of sources) writeFileSync(path, `Existing instructions from ${path}`);
    writeFileSync(privateFile, "PRIVATE_AGENT_MARKER");
    const owned = createCodexRuntime({
      spawnProcess: (args, options) =>
        defaultSpawnProcess(args, {
          ...options,
          env: {
            PATH: process.env.PATH ?? "",
            HOME: root,
            CODEX_HOME: home,
            ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
          },
        }),
    });
    try {
      const input = {
        prompt: "",
        events: events(),
        cwd,
        env: { CODEX_HOME: home, PSTDIO_SESSION_ID: "native-discovery" },
      };
      const worker = owned.worker(input);
      await worker.load(input);
      // Neither a guessed config key nor the documented filename-only fallback is an additive
      // instruction-file API. Keep this explicit until native Codex exposes a qualifying path.
      for (const config of [
        {},
        { project_doc_fallback_filenames: [privateFile] },
        { agent_instructions_file: privateFile },
      ]) {
        const result = (await worker.request("thread/start", {
          cwd,
          sandbox: "read-only",
          approvalPolicy: "never",
          config,
        })) as { instructionSources: string[]; sandbox: { type: string }; approvalPolicy: string };
        expect(result.instructionSources.map((path) => realpathSync(path))).toEqual(
          sources.map((path) => realpathSync(path)),
        );
        expect(result.instructionSources).not.toContain(privateFile);
        expect(result.sandbox).toMatchObject({ type: "readOnly" });
        expect(result.approvalPolicy).toBe("never");
      }
      await expect(
        worker.request("thread/start", {
          cwd,
          environments: [
            { environmentId: "local", cwd },
            { environmentId: "local", cwd: join(root, "private") },
          ],
        }),
      ).rejects.toThrow("duplicate turn environment id");
      const roots = (await worker.request("thread/start", {
        cwd,
        sandbox: "read-only",
        approvalPolicy: "never",
        environments: [{ environmentId: "local", cwd, runtimeWorkspaceRoots: [project, join(root, "private")] }],
      })) as { cwd: string; instructionSources: string[] };
      expect(roots.cwd).toBe(cwd);
      expect(roots.instructionSources.map((path) => realpathSync(path))).toEqual(
        sources.map((path) => realpathSync(path)),
      );
      for (const path of sources) expect(readFileSync(path, "utf8")).toBe(`Existing instructions from ${path}`);
      expect(readFileSync(privateFile, "utf8")).toBe("PRIVATE_AGENT_MARKER");
    } finally {
      await owned.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("idle release stops only its MCP processes and restores the saved thread and paused goal", async () => {
    const home = mkdtempSync(join(tmpdir(), "codex-idle-home-"));
    const log = join(home, "mcp-pids");
    writeFileSync(
      join(home, "config.toml"),
      `[mcp_servers.cleanup_fixture]\ncommand = ${JSON.stringify(process.execPath)}\nargs = ${JSON.stringify([join(import.meta.dir, "mcp-process.fixture.ts"), log])}\n`,
    );
    const owned = createCodexRuntime();
    const input = (id: string) => ({
      prompt: "",
      events: events(),
      cwd: home,
      env: { CODEX_HOME: home, PSTDIO_SESSION_ID: id, PSTDIO_PROJECT_ID: "p" },
    });
    const pids = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(Number) : []);
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
      } catch (error) {
        return (error as NodeJS.ErrnoException).code !== "ESRCH";
      }
      if (process.platform !== "linux") return true;
      try {
        // Codex can leave an exited MCP child in the process table until it is reaped.
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        const state = fields[0];
        const threadCount = Number(fields[17]);
        return !((state === "Z" || state === "X") && threadCount === 1);
      } catch (error) {
        return (error as NodeJS.ErrnoException).code !== "ENOENT";
      }
    };
    try {
      const first = owned.worker(input("a"));
      const id = await first.load(input("a"));
      await first.request("mcpServerStatus/list", {});
      const firstPids = pids().filter(alive);
      await first.request("thread/goal/set", { threadId: id, objective: "Keep this persisted goal", status: "paused" });
      const second = owned.worker(input("b"));
      const otherId = await second.load(input("b"));
      await second.request("mcpServerStatus/list", {});
      const allPids = pids().filter(alive);
      const otherPids = allPids.filter((pid) => !firstPids.includes(pid));
      expect(firstPids.length).toBeGreaterThan(0);
      expect(otherPids.length).toBeGreaterThan(0);
      expect(await owned.releaseSession("p", "a")).toBe(true);
      for (let i = 0; i < 100 && firstPids.some(alive); i++) await Bun.sleep(10);
      expect(firstPids.filter(alive)).toEqual([]);
      expect(otherPids.some(alive)).toBe(true);
      expect(await second.request("thread/goal/get", { threadId: otherId })).toMatchObject({ goal: null });
      const resumedInput = { ...input("a"), agentSessionId: id };
      const resumed = owned.worker(resumedInput);
      expect(await resumed.load(resumedInput)).toBe(id);
      expect(await resumed.request("thread/goal/get", { threadId: id })).toMatchObject({
        goal: { status: "paused", objective: "Keep this persisted goal" },
      });
    } finally {
      await owned.dispose();
      rmSync(home, { recursive: true, force: true });
    }
  }, 15_000);
  test("is detected as supported", async () => {
    expect(await detectCodex(context)).toMatchObject({ available: true });
  });

  test("lists its models", async () => {
    expect((await discoverCodexModels()).length).toBeGreaterThan(0);
  });

  test("retains Fast speed and accepts an explicit switch to Standard", async () => {
    const input = {
      prompt: "",
      events: events(),
      cwd: codexHome,
      env: { ...env, PSTDIO_SESSION_ID: "speed" },
      params: { service_tier: "fast" },
    };
    let onSettings: ((threadId: string, tier: string | null) => void) | undefined;
    const owned = createCodexRuntime({
      spawnProcess: (...args) => {
        const child = defaultSpawnProcess(...args);
        const observer = createInterface({ input: child.stdout });
        observer.on("line", (line) => {
          const message = JSON.parse(line) as {
            method?: string;
            params?: { threadId: string; threadSettings: { serviceTier: string | null } };
          };
          if (message.method === "thread/settings/updated" && message.params)
            onSettings?.(message.params.threadId, message.params.threadSettings.serviceTier);
        });
        child.onExit.then(() => observer.close());
        return child;
      },
    });
    try {
      const worker = owned.worker(input);
      const threadId = await worker.load(input);
      // Empty threads have no rollout to resume; a paused goal persists one without a model turn.
      await worker.request("thread/goal/set", { threadId, objective: "Check speed", status: "paused" });
      const fast = (await worker.request("thread/resume", { threadId })) as { serviceTier: string };
      expect(["fast", "priority"]).toContain(fast.serviceTier);
      await owned.dispose();
      const resumedInput = { ...input, agentSessionId: threadId, params: { service_tier: "default" } };
      const resumed = owned.worker(resumedInput);
      await resumed.load(resumedInput);
      expect(await resumed.request("thread/resume", { threadId })).toMatchObject({ serviceTier: "default" });
      const nextSettings = (tiers: string[]) => {
        const applied = Promise.withResolvers<void>();
        onSettings = (id, tier) => {
          if (id !== threadId || !tier || !tiers.includes(tier)) return;
          onSettings = undefined;
          applied.resolve();
        };
        return applied.promise;
      };
      // The response acknowledges queueing; this notification confirms the core applied the update.
      const fastApplied = nextSettings(["fast", "priority"]);
      await resumed.request("thread/settings/update", { threadId, serviceTier: "fast" });
      await fastApplied;
      const warm = (await resumed.request("thread/resume", { threadId })) as { serviceTier: string };
      expect(["fast", "priority"]).toContain(warm.serviceTier);
      const standardApplied = nextSettings(["default"]);
      await resumed.request("thread/settings/update", { threadId, serviceTier: "default" });
      await standardApplied;
      expect(await resumed.request("thread/resume", { threadId })).toMatchObject({ serviceTier: "default" });
    } finally {
      await owned.dispose();
    }
  });

  test("starts a thread and controls its goal through the app server", async () => {
    const input = {
      prompt: "",
      events: events(),
      cwd: codexHome,
      env: { ...env, PSTDIO_SESSION_ID: "first", PSTDIO_PROJECT_ID: "p" },
    };
    const worker = runtime.worker(input);
    const threadId = await worker.load(input);
    await worker.request("thread/goal/set", { threadId, objective: "Check the supported protocol" });
    expect(await worker.request("thread/goal/get", { threadId })).toMatchObject({ goal: { status: "active" } });
    await worker.request("thread/goal/set", { threadId, status: "paused" });
    expect(await worker.request("thread/goal/get", { threadId })).toMatchObject({ goal: { status: "paused" } });
    const otherInput = { ...input, env: { ...env, PSTDIO_SESSION_ID: "second" } };
    const other = runtime.worker(otherInput);
    const otherId = await other.load(otherInput);
    expect(spawns).toBe(1);
    expect(otherId).not.toBe(threadId);
    expect(await other.request("thread/goal/get", { threadId: otherId })).toMatchObject({ goal: null });
    await runtime.disposeScope("p");
    expect(other.isClosed()).toBe(false);

    await other.request("thread/goal/set", { threadId: otherId, objective: "Readback" });
    await other.request("thread/goal/set", { threadId: otherId, status: "paused" });
    await other.request("thread/goal/clear", { threadId: otherId });
    expect(await other.readMessages(otherId)).toEqual([]);
    expect(await other.readMessages(otherId)).toEqual([]);
  });
});

describe.if(enabled)("installed Codex delegated task environment", () => {
  test("cold rotation changes synthetic shell credentials without replacing another session's transport", async () => {
    const home = mkdtempSync(join(tmpdir(), "codex-credential-home-"));
    const waiting = new Map<string, { output: string; complete: (value: string) => void }>();
    let ownedSpawns = 0;
    const observers: ReturnType<typeof createInterface>[] = [];
    const owned = createCodexRuntime({
      spawnProcess: (...args) => {
        ownedSpawns++;
        const child = defaultSpawnProcess(...args);
        const observer = createInterface({ input: child.stdout });
        observers.push(observer);
        observer.on("line", (line) => {
          const message = JSON.parse(line);
          const request = waiting.get(message.params?.threadId);
          if (!request) return;
          if (message.method === "item/completed" && message.params.item?.type === "commandExecution")
            request.output = message.params.item.aggregatedOutput ?? "";
          if (message.method === "turn/completed") {
            waiting.delete(message.params.threadId);
            request.complete(request.output);
          }
        });
        child.onExit.then(() => observer.close());
        return child;
      },
    });
    const input = (sessionId: string, token: string) => ({
      prompt: "",
      events: events(),
      cwd: home,
      env: {
        CODEX_HOME: home,
        PSTDIO_SESSION_ID: sessionId,
        PSTDIO_PROJECT_ID: "credential-fixture",
        PSTDIO_INVOCATION_TOKEN: token,
      },
    });
    const shell = async (worker: ReturnType<typeof owned.worker>, threadId: string) => {
      const result = Promise.withResolvers<string>();
      waiting.set(threadId, { output: "", complete: result.resolve });
      await worker.request("thread/shellCommand", {
        threadId,
        command: "printf '%s' \"$PSTDIO_INVOCATION_TOKEN\"",
        timeoutMs: 5000,
      });
      return result.promise;
    };
    try {
      const firstInput = input("request-session", "synthetic-a");
      const worker = owned.worker(firstInput);
      const id = await worker.load(firstInput);
      const otherInput = input("unrelated-session", "synthetic-other");
      const other = owned.worker(otherInput);
      const otherId = await other.load(otherInput);
      expect(await shell(worker, id)).toBe("synthetic-a");
      const resumed = { ...input("request-session", "synthetic-b"), agentSessionId: id };
      expect(await worker.load(resumed, true)).toBe(id);
      expect(await shell(worker, id)).toBe("synthetic-b");
      expect(await shell(other, otherId)).toBe("synthetic-other");
      expect(await worker.load({ ...resumed, env: { ...resumed.env, PSTDIO_INVOCATION_TOKEN: "" } }, true)).toBe(id);
      expect(await shell(worker, id)).toBe("");
      expect(ownedSpawns).toBe(1);
    } finally {
      await owned.dispose();
      for (const observer of observers) observer.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 15_000);
});
