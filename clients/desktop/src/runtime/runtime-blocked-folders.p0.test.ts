import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuntimeDescriptor, RuntimeShutdownResult } from "pstdio/runtime";
import { DesktopRuntimeManager } from "./runtime-manager";
import type { RuntimeManagerDeps } from "./runtime-manager-deps";

const blockedRuntime: RuntimeDescriptor = {
  schemaVersion: 1,
  protocolVersion: 1,
  pid: 1234,
  instanceId: "started-by-job",
  ownerType: "persistent",
  origin: "http://127.0.0.1:43127",
  token: "runtime-secret",
  appVersion: "0.54.0",
  startedAt: "2026-12-24T10:39:40.456Z",
};
const ownRuntime = { ...blockedRuntime, pid: 5678, instanceId: "started-by-app", ownerType: "desktop" as const };
const activity = { sessions: [{ id: "s", label: "Supervisor" }], terminals: [], jobs: [] };

class RuntimeChild extends EventEmitter {
  pid = ownRuntime.pid;
  output = "";
  readOutput = () => this.output;
  kill() {
    queueMicrotask(() => this.emit("exit", null, "SIGTERM"));
    return true;
  }
}

const createDesktop = (input: {
  running: RuntimeDescriptor | null;
  appCanRead?: boolean;
  overrides?: Partial<RuntimeManagerDeps>;
  active?: boolean;
  confirm?: boolean | (() => Promise<boolean>);
  /** How another program's runtime wins the first start: it holds the lock, or it is ready first. */
  loseRace?: "locked" | "ready";
  /** The runtime stops, but its reply never arrives. */
  loseReply?: boolean;
  /** Work that starts while the question is open. */
  lateSession?: boolean;
}) => {
  const root = mkdtempSync(join(tmpdir(), "desktop-blocked-"));
  const descriptorPath = join(root, "runtime.json");
  const calls: string[] = [];
  let intentionalShutdowns = 0;
  let running = input.running;
  let loseRace = input.loseRace;
  const manager = new DesktopRuntimeManager(
    {
      descriptorPath,
      resolveSidecarPath: () => "/app/pstdio",
      onIntentionalShutdown: () => {
        intentionalShutdowns += 1;
      },
      onUnexpectedExit: () => {},
      onPhase: () => {},
      confirmBlockedRestart: async ({ folders }) => {
        calls.push(`confirm ${folders.join()}`);
        return typeof input.confirm === "function" ? input.confirm() : (input.confirm ?? false);
      },
    },
    {
      canReadFolder: async () => input.appCanRead ?? true,
      readBlockedFolders: async (descriptor) =>
        descriptor.instanceId === blockedRuntime.instanceId ? ["/Users/me/Documents/app"] : [],
      requestRuntimeShutdown: async (
        descriptor,
        force,
        _fetch,
        _signal,
        confirmation,
      ): Promise<RuntimeShutdownResult> => {
        calls.push(force ? "force stop" : (confirmation ?? "stop"));
        if (input.active && !force) {
          const late = input.lateSession && calls.some((call) => call.startsWith("confirm"));
          const sessions = late ? [...activity.sessions, { id: "late", label: "Late" }] : activity.sessions;
          const current = late ? "second consent" : "first consent";
          if (confirmation !== current)
            return { state: "active", activity: { ...activity, sessions }, confirmation: current };
        }
        writeFileSync(`${descriptorPath}.shutdown`, JSON.stringify(descriptor));
        running = null;
        return { state: input.loseReply ? "failed" : "accepted" };
      },
      waitForRuntimeExit: async () => {},
      discoverRuntime: async () => (running ? { state: "healthy", descriptor: running } : { state: "missing" }),
      readRuntimeDescriptor: () => running,
      isRuntimePidAlive: () => true,
      resolveEnvironment: async () => ({}),
      existsSync: () => true,
      createInstanceId: () => ownRuntime.instanceId,
      // The control stream of an attached runtime drops at once, which rechecks shutdown receipts.
      observeRuntimeShutdown: async (_descriptor, _onShutdown, _fetch, _signal, onDisconnect) => onDisconnect?.(),
      sleep: async () => {},
      spawn: () => {
        calls.push("spawn");
        const child = new RuntimeChild();
        if (loseRace) {
          running = blockedRuntime;
          if (loseRace === "locked") {
            child.output = "Error: pstdio.db is in use — refusing to open it a second time";
            queueMicrotask(() => child.emit("exit", 1, null));
          }
          loseRace = undefined;
        } else running = ownRuntime;
        return child;
      },
      ...input.overrides,
    },
  );
  return {
    calls,
    cancelStart: () => manager.cancelStart(),
    intentionalShutdowns: () => intentionalShutdowns,
    start: async () => {
      try {
        return (await manager.start()).descriptor.instanceId;
      } finally {
        await manager.detach();
        rmSync(root, { recursive: true, force: true });
      }
    },
  };
};

test("replaces a background runtime that cannot read folders this app can", async () => {
  const desktop = createDesktop({ running: blockedRuntime });
  expect(await desktop.start()).toBe(ownRuntime.instanceId);
  expect(desktop.calls).toEqual(["stop", "spawn"]);
  // Stopping the old runtime must not close the app that asked for it.
  expect(desktop.intentionalShutdowns()).toBe(0);
});

test("replaces a blocked runtime whose shutdown reply is lost", async () => {
  const desktop = createDesktop({ running: blockedRuntime, loseReply: true });
  expect(await desktop.start()).toBe(ownRuntime.instanceId);
  expect(desktop.intentionalShutdowns()).toBe(0);
});

test.each([
  "locked",
  "ready",
] as const)("recovers when a login item's blocked runtime is %s before the app's own", async (loseRace) => {
  const desktop = createDesktop({ running: null, loseRace });
  expect(await desktop.start()).toBe(ownRuntime.instanceId);
  expect(desktop.calls).toEqual(["spawn", "stop", "spawn"]);
});

test("reports a database conflict if a different runtime wins every launch attempt", async () => {
  const desktop = createDesktop({
    running: null,
    overrides: {
      discoverRuntime: async (_path, options) =>
        options?.expectedRuntime ? { state: "healthy", descriptor: blockedRuntime } : { state: "missing" },
    },
  });
  await expect(desktop.start()).rejects.toThrow("database_ownership_conflict:");
});

test("keeps a runtime when restarting it would not restore access", async () => {
  const desktop = createDesktop({ running: blockedRuntime, appCanRead: false });
  expect(await desktop.start()).toBe(blockedRuntime.instanceId);
  expect(desktop.calls).toEqual([]);
});

test.each([
  { confirm: false, instance: blockedRuntime.instanceId, after: [] },
  { confirm: true, instance: ownRuntime.instanceId, after: ["first consent", "spawn"] },
])("stops active work only with consent (confirmed: $confirm)", async ({ confirm, instance, after }) => {
  const desktop = createDesktop({ running: blockedRuntime, active: true, confirm });
  expect(await desktop.start()).toBe(instance);
  expect(desktop.calls).toEqual(["stop", "confirm /Users/me/Documents/app", ...after]);
});

test("asks again about work that started while the question was open", async () => {
  const desktop = createDesktop({ running: blockedRuntime, active: true, confirm: true, lateSession: true });
  await desktop.start();
  const ask = "confirm /Users/me/Documents/app";
  expect(desktop.calls).toEqual(["stop", ask, "first consent", ask, "second consent", "spawn"]);
});

test.each([
  "readBlockedFolders",
  "canReadFolder",
  "requestRuntimeShutdown",
  "waitForRuntimeExit",
] as const)("Quit cancels startup while %s is pending", async (step) => {
  const entered = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<never>();
  const desktop = createDesktop({
    running: blockedRuntime,
    overrides: {
      [step]: () => {
        entered.resolve();
        return pending.promise;
      },
    },
  });
  const result = desktop.start().catch((error: unknown) => error);
  await entered.promise;
  await desktop.cancelStart();
  expect(await result).toMatchObject({ name: "AbortError" });
  pending.reject(new Error("late failure"));
  expect(desktop.calls).toEqual(step === "waitForRuntimeExit" ? ["stop"] : []);
});

test("a late restart confirmation cannot stop work after Quit", async () => {
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<boolean>();
  const desktop = createDesktop({
    running: blockedRuntime,
    active: true,
    confirm: () => {
      asked.resolve();
      return answer.promise;
    },
  });
  const result = desktop.start().catch((error: unknown) => error);
  await asked.promise;
  await desktop.cancelStart();
  expect(await result).toMatchObject({ name: "AbortError" });
  answer.resolve(true);
  await Bun.sleep(0);
  expect(desktop.calls).toEqual(["stop", "confirm /Users/me/Documents/app"]);
});
