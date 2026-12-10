import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DesktopRuntimeManager } from "./runtime-manager";

const descriptor = {
  schemaVersion: 1 as const,
  protocolVersion: 1 as const,
  pid: 1234,
  instanceId: "runtime-one",
  ownerType: "desktop" as const,
  origin: "http://127.0.0.1:43127" as const,
  token: "runtime-secret",
  appVersion: "0.25.2",
  startedAt: "2026-08-06T08:00:00.000Z",
};

class RuntimeChild extends EventEmitter {
  exitOnKill = false;
  killedWith: NodeJS.Signals | number | undefined;
  killedSignals: (NodeJS.Signals | number | undefined)[] = [];
  output = "";
  readOutput = () => this.output;

  kill(signal?: NodeJS.Signals | number) {
    this.killedWith = signal;
    this.killedSignals.push(signal);
    if (this.exitOnKill) queueMicrotask(() => this.emit("exit", null, signal));
    return true;
  }
}

test.each([
  "announced",
  "unconfirmed",
  "detached",
  "replaced",
])("reconciles a lost shutdown response against its runtime owner (%s)", async (outcome) => {
  const root = mkdtempSync(join(tmpdir(), "desktop-shutdown-response-"));
  const descriptorPath = join(root, "runtime.json");
  let attached = descriptor;
  let onShutdown = () => {};
  let announcements = 0;
  const manager = new DesktopRuntimeManager(
    {
      descriptorPath,
      resolveSidecarPath: () => "/app/pstdio",
      onIntentionalShutdown() {
        announcements++;
      },
      onUnexpectedExit() {},
      onPhase() {},
    },
    {
      discoverRuntime: async () => ({ state: "healthy", descriptor: attached }),
      observeRuntimeShutdown: async (_runtime, listener) => {
        onShutdown = listener;
      },
      requestRuntimeShutdown: async () => {
        if (outcome === "announced") {
          writeFileSync(`${descriptorPath}.shutdown`, JSON.stringify(descriptor));
          onShutdown();
        }
        if (outcome === "detached") await manager.detach();
        if (outcome === "replaced") {
          await manager.detach();
          attached = { ...descriptor, instanceId: "replacement-runtime" };
          await manager.start();
          return { state: "accepted" };
        }
        return { state: "failed" };
      },
    },
  );
  await manager.start();
  try {
    expect(await manager.requestShutdown(true)).toEqual({ state: outcome === "announced" ? "accepted" : "failed" });
    if (outcome === "replaced") {
      onShutdown();
      expect(announcements).toBe(1);
    }
  } finally {
    await manager.detach();
    rmSync(root, { recursive: true, force: true });
  }
});

test("reopening waits for the previous desktop runtime to release its descriptor", async () => {
  const root = mkdtempSync(join(tmpdir(), "desktop-reopen-"));
  const descriptorPath = join(root, "runtime.json");
  const replacement = { ...descriptor, instanceId: "replacement-runtime" };
  const child = new RuntimeChild();
  const calls: string[] = [];
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  writeFileSync(`${descriptorPath}.shutdown`, JSON.stringify(descriptor));
  let retired = false;
  const manager = new DesktopRuntimeManager(
    {
      descriptorPath,
      resolveSidecarPath: () => "/app/pstdio",
      onIntentionalShutdown() {},
      onUnexpectedExit() {},
      onPhase() {},
    },
    {
      discoverRuntime: async (_path, options) => {
        calls.push("discover");
        if (!retired) return { state: "healthy", descriptor };
        return options?.expectedRuntime ? { state: "healthy", descriptor: replacement } : { state: "missing" };
      },
      isRuntimePidAlive: () => true,
      resolveEnvironment: async () => ({}),
      existsSync: () => true,
      createInstanceId: () => replacement.instanceId,
      observeRuntimeShutdown: async () => {},
      sleep: async () => {
        calls.push("wait");
        retired = true;
        unlinkSync(descriptorPath);
      },
      spawn: () => Object.assign(child, { pid: replacement.pid }),
    },
  );
  try {
    await expect(manager.start()).resolves.toMatchObject({ descriptor: replacement });
    expect(calls).toEqual(["wait", "discover", "discover"]);
  } finally {
    await manager.detach();
    rmSync(root, { recursive: true, force: true });
  }
});

describe("DesktopRuntimeManager", () => {
  test("attaches to a healthy runtime without running shell startup", async () => {
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => {
          throw new Error("Must not select a sidecar for a running runtime");
        },
        onIntentionalShutdown() {},
        onUnexpectedExit() {},
        onPhase() {},
      },
      {
        discoverRuntime: async () => ({ state: "healthy", descriptor }),
        observeRuntimeShutdown: async () => {},
        resolveEnvironment: async () => {
          throw new Error("Must not load shell startup for a running runtime");
        },
      },
    );

    await expect(manager.start()).resolves.toEqual({ descriptor, external: false });
    await manager.detach();
  });

  test("refuses a different runtime that publishes the descriptor while the sidecar starts", async () => {
    const child = new RuntimeChild();
    child.exitOnKill = true;
    const replacement = { ...descriptor, instanceId: "replacement-runtime" };
    const discoveries = [{ state: "missing" as const }, { state: "healthy" as const, descriptor: replacement }];
    let spawnedArgs: string[] = [];
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => "/app/pstdio",
        onIntentionalShutdown: () => {},
        onUnexpectedExit: () => {},
        onPhase: () => {},
      },
      {
        resolveEnvironment: async () => ({ ...process.env }),
        createInstanceId: () => descriptor.instanceId,
        discoverRuntime: async () => discoveries.shift()!,
        existsSync: () => true,
        observeRuntimeShutdown: async () => {},
        sleep: () => new Promise(() => {}),
        spawn: (_path, args) => {
          spawnedArgs = args;
          return child;
        },
      },
    );

    await expect(manager.start()).rejects.toThrow("unexpected_exit");
    expect(spawnedArgs).toContain("--instance-id");
    expect(child.killedWith).toBe("SIGTERM");
  });

  test("reports the sidecar failure after discovery fails and the process exits", async () => {
    const child = new RuntimeChild();
    const discoveries = [
      { state: "missing" as const },
      { state: "unsafe" as const, reason: "ownership_uncertain" as const },
    ];
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => "/app/pstdio",
        onIntentionalShutdown: () => {},
        onUnexpectedExit: () => {},
        onPhase: () => {},
      },
      {
        resolveEnvironment: async () => ({ ...process.env }),
        createInstanceId: () => descriptor.instanceId,
        discoverRuntime: async () => discoveries.shift()!,
        existsSync: () => true,
        observeRuntimeShutdown: async () => {},
        sleep: async () => {},
        spawn: () => child,
      },
    );

    const startup = manager.start();
    let settled = false;
    void startup.catch(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(child.killedSignals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(settled).toBe(false);

    child.output = `${JSON.stringify({ event: "db.open.failed", err: { message: "WebAssembly trap" } })}\n`;
    child.emit("exit", null, "SIGKILL");
    await expect(startup).rejects.toThrow("pglite_recovery_failure");
  });

  test("reports an unexpected child exit after a spawned runtime became ready", async () => {
    const child = new RuntimeChild();
    const discoveries = [{ state: "missing" as const }, { state: "healthy" as const, descriptor }];
    let unexpected = "";
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => "/app/pstdio",
        onIntentionalShutdown: () => {},
        onUnexpectedExit: (detail) => {
          unexpected = detail;
        },
        onPhase: () => {},
      },
      {
        resolveEnvironment: async () => ({ ...process.env }),
        createInstanceId: () => descriptor.instanceId,
        discoverRuntime: async () => discoveries.shift()!,
        existsSync: () => true,
        observeRuntimeShutdown: async () => {},
        sleep: async () => {},
        spawn: () => child,
      },
    );

    await expect(manager.start()).resolves.toMatchObject({ descriptor });
    child.output = "runtime crashed";
    child.emit("exit", 1, null);

    expect(unexpected).toContain("runtime crashed");
  });

  test.each([
    "before exit",
    "after exit",
    "missing",
  ])("closes normally when the shutdown event is %s", async (delivery) => {
    const child = new RuntimeChild();
    const discoveries = [{ state: "missing" as const }, { state: "healthy" as const, descriptor }];
    let onShutdown = () => {};
    let intentional = 0;
    let unexpected = 0;
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => "/app/pstdio",
        onIntentionalShutdown: () => {
          intentional += 1;
        },
        onUnexpectedExit: () => {
          unexpected += 1;
        },
        onPhase: () => {},
      },
      {
        resolveEnvironment: async () => ({ ...process.env }),
        createInstanceId: () => descriptor.instanceId,
        discoverRuntime: async () => discoveries.shift()!,
        existsSync: () => true,
        observeRuntimeShutdown: async (_runtime, listener) => {
          onShutdown = listener;
        },
        sleep: async () => {},
        spawn: () => child,
      },
    );

    await manager.start();
    if (delivery === "before exit") onShutdown();
    child.emit("exit", 0, null);
    if (delivery === "after exit") onShutdown();

    expect(intentional).toBe(1);
    expect(unexpected).toBe(0);
  });

  test.skipIf(process.platform === "win32")(
    "starts the runtime with the bundled pst first on PATH, so its agents can run pst",
    async () => {
      const child = new RuntimeChild();
      const discoveries = [{ state: "missing" as const }, { state: "healthy" as const, descriptor }];
      let path: string | undefined;
      const manager = new DesktopRuntimeManager(
        {
          descriptorPath: "/tmp/runtime.json",
          resolveSidecarPath: () => "/Applications/Prompt Studio.app/Contents/Resources/bin/pstdio",
          onIntentionalShutdown: () => {},
          onUnexpectedExit: () => {},
          onPhase: () => {},
        },
        {
          resolveEnvironment: async () => ({ PATH: "/opt/homebrew/bin:/usr/bin:/bin" }),
          createInstanceId: () => descriptor.instanceId,
          discoverRuntime: async () => discoveries.shift()!,
          existsSync: () => true,
          observeRuntimeShutdown: async () => {},
          sleep: async () => {},
          spawn: (_path, _args, options) => {
            path = options.env.PATH;
            return child;
          },
        },
      );

      await manager.start();

      expect(path).toBe("/Applications/Prompt Studio.app/Contents/Resources/bin:/opt/homebrew/bin:/usr/bin:/bin");
    },
  );

  test("attaches an explicit external runtime without process ownership checks or sidecar selection", async () => {
    let discovered = false;
    let selectedSidecar = false;
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/isolated/runtime.json",
        externalRuntime: true,
        resolveSidecarPath: () => {
          selectedSidecar = true;
          return "/app/pstdio";
        },
        onIntentionalShutdown: () => {},
        onUnexpectedExit: () => {},
        onPhase: () => {},
      },
      {
        discoverRuntime: async () => {
          discovered = true;
          return { state: "missing" };
        },
        observeRuntimeShutdown: async () => {},
        readRuntimeDescriptor: () => descriptor,
        verifyExternalRuntime: async () => descriptor,
      },
    );

    await expect(manager.start()).resolves.toEqual({ descriptor, external: true });
    expect(discovered).toBe(false);
    expect(selectedSidecar).toBe(false);
  });
});

describe("DesktopRuntimeManager after the runtime stops", () => {
  test("has no runtime to shut down after the spawned runtime crashes", async () => {
    const child = new RuntimeChild();
    const discoveries = [{ state: "missing" as const }, { state: "healthy" as const, descriptor }];
    const shutdownRequests: string[] = [];
    let stoppedObserving = false;
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => "/app/pstdio",
        onIntentionalShutdown: () => {},
        onUnexpectedExit: () => {},
        onPhase: () => {},
      },
      {
        resolveEnvironment: async () => ({ ...process.env }),
        createInstanceId: () => descriptor.instanceId,
        discoverRuntime: async () => discoveries.shift() ?? { state: "missing" as const },
        existsSync: () => true,
        observeRuntimeShutdown: async (_runtime, _listener, _fetch, signal) => {
          signal?.addEventListener("abort", () => {
            stoppedObserving = true;
          });
        },
        requestRuntimeShutdown: async (runtime) => {
          shutdownRequests.push(runtime.instanceId);
          return { state: "failed" as const };
        },
        sleep: async () => {},
        spawn: () => child,
      },
    );

    await manager.start();
    child.output = `runtime crashed with ${descriptor.token}`;
    child.emit("exit", 1, null);

    expect(manager.runtime).toBeNull();
    expect(stoppedObserving).toBe(true);
    expect(await manager.refreshRuntime()).toBeNull();
    expect(shutdownRequests).toEqual([]);
    expect(manager.lastDescriptor).toEqual(descriptor);
    expect(manager.diagnosticsDetail()).not.toContain(descriptor.token);
  });

  test("forgets an attached runtime once discovery no longer finds it", async () => {
    const discoveries = [{ state: "healthy" as const, descriptor }, { state: "missing" as const }];
    const manager = new DesktopRuntimeManager(
      {
        descriptorPath: "/tmp/runtime.json",
        resolveSidecarPath: () => "/app/pstdio",
        onIntentionalShutdown: () => {},
        onUnexpectedExit: () => {},
        onPhase: () => {},
      },
      {
        discoverRuntime: async () => discoveries.shift()!,
        observeRuntimeShutdown: async () => {},
      },
    );

    await expect(manager.start()).resolves.toMatchObject({ descriptor });

    expect(await manager.refreshRuntime()).toBeNull();
    expect(manager.runtime).toBeNull();
  });
});

test("announces the owned runtime when its descriptor appears during the first readiness probe", async () => {
  const root = mkdtempSync(join(tmpdir(), "desktop-starting-announcement-"));
  const descriptorPath = join(root, "runtime.json");
  const child = new RuntimeChild();
  const announced: string[] = [];
  const manager = new DesktopRuntimeManager(
    {
      descriptorPath,
      resolveSidecarPath: () => "/app/pstdio",
      onPhase() {},
      onIntentionalShutdown() {},
      onUnexpectedExit() {},
    },
    {
      discoverRuntime: async (_path, options) => {
        if (!options?.expectedRuntime) return { state: "missing" };
        writeFileSync(descriptorPath, JSON.stringify(descriptor));
        return { state: "healthy", descriptor };
      },
      isRuntimePidAlive: () => true,
      resolveEnvironment: async () => ({}),
      existsSync: () => true,
      createInstanceId: () => descriptor.instanceId,
      spawn: () => Object.assign(child, { pid: descriptor.pid }),
      observeRuntimeShutdown: async () => {},
    },
  );
  try {
    await manager.start((runtime) => announced.push(runtime.instanceId));
    expect(announced).toEqual([descriptor.instanceId]);
  } finally {
    await manager.detach();
    rmSync(root, { recursive: true, force: true });
  }
});
