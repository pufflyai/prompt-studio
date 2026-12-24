import { describe, expect, test } from "bun:test";
import { createSidecarLaunchArguments } from "pstdio/runtime";
import {
  classifyRuntimeFailure,
  reconcileRuntimeOwnership,
  verifyExternalRuntime,
  waitForDesktopRuntime,
} from "./runtime-controller";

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

describe("desktop runtime controller", () => {
  test("spawns a desktop-owned loopback runtime without putting secrets in arguments", () => {
    const args = createSidecarLaunchArguments("runtime-one");

    expect(args).toEqual([
      "serve",
      "--foreground",
      "--owner",
      "desktop",
      "--instance-id",
      "runtime-one",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
    ]);
    expect(args.join(" ")).not.toContain("token");
  });

  test("waits for matching authenticated discovery after spawn", async () => {
    const discoveries = [{ state: "missing" as const }, { state: "healthy" as const, descriptor }];

    const result = await waitForDesktopRuntime("/tmp/runtime.json", "runtime-one", {
      discover: async () => discoveries.shift()!,
      signal: new AbortController().signal,
      sleep: async () => {},
    });

    expect(result).toEqual(descriptor);
  });

  test("keeps waiting for a healthy runtime during a slow first start", async () => {
    let elapsed = 0;
    const result = await waitForDesktopRuntime("/tmp/runtime.json", "runtime-one", {
      discover: async () => (elapsed >= 25_000 ? { state: "healthy", descriptor } : { state: "missing" }),
      signal: new AbortController().signal,
      sleep: async () => {
        elapsed += 5_000;
      },
    });

    expect(result).toEqual(descriptor);
    expect(elapsed).toBe(25_000);
  });

  test("keeps waiting through readiness connection failures for the expected live runtime", async () => {
    const discoveries = [
      { state: "starting" as const, descriptor },
      { state: "starting" as const, descriptor },
      { state: "healthy" as const, descriptor },
    ];
    expect(
      await waitForDesktopRuntime("/tmp/runtime.json", descriptor.instanceId, {
        discover: async () => discoveries.shift()!,
        signal: new AbortController().signal,
        sleep: async () => {},
      }),
    ).toEqual(descriptor);
    expect(discoveries).toHaveLength(0);
  });

  test("rejects a replacement runtime even while it is starting", async () => {
    await expect(
      waitForDesktopRuntime("/tmp/runtime.json", descriptor.instanceId, {
        discover: async () => ({ state: "starting", descriptor: { ...descriptor, instanceId: "replacement" } }),
        signal: new AbortController().signal,
        sleep: async () => {},
      }),
    ).rejects.toThrow("replacement runtime");
  });

  test("verifies an external runtime without inspecting its host PID", async () => {
    let request: Request | undefined;

    await expect(
      verifyExternalRuntime(descriptor, new AbortController().signal, async (input, init) => {
        request = new Request(input, init);
        return Response.json({
          ok: true,
          protocolVersion: 1,
          instanceId: descriptor.instanceId,
          ownerType: descriptor.ownerType,
        });
      }),
    ).resolves.toBe(descriptor);

    expect(request!.url).toBe(`${descriptor.origin}/runtime/ready`);
    expect(request!.headers.get("authorization")).toBe(`Bearer ${descriptor.token}`);
  });

  test("rejects an external descriptor for a replacement runtime", async () => {
    await expect(
      verifyExternalRuntime(descriptor, new AbortController().signal, async () =>
        Response.json({ ok: true, protocolVersion: 1, instanceId: "replacement", ownerType: "persistent" }),
      ),
    ).rejects.toThrow("External runtime identity did not match");
  });

  test("observes desktop-to-persistent promotion before deciding how to quit", () => {
    expect(
      reconcileRuntimeOwnership(descriptor, {
        state: "healthy",
        descriptor: { ...descriptor, ownerType: "persistent" },
      }).ownerType,
    ).toBe("persistent");
    expect(
      reconcileRuntimeOwnership(descriptor, {
        state: "healthy",
        descriptor: { ...descriptor, instanceId: "replacement", ownerType: "persistent" },
      }).ownerType,
    ).toBe("desktop");
  });

  test("classifies actionable startup failures", () => {
    expect(classifyRuntimeFailure("app.db is in use — refusing to open it a second time").code).toBe(
      "database_ownership_conflict",
    );
    expect(classifyRuntimeFailure("SQLiteError: file is not a database").code).toBe("database_recovery_failure");
    expect(classifyRuntimeFailure("listen EADDRINUSE: address already in use").code).toBe("port_bind_failure");
    expect(classifyRuntimeFailure("Failed to start server. Is port 59152 in use?").code).toBe("port_bind_failure");
    expect(classifyRuntimeFailure("pstdio.db is in use — refusing to open it a second time").code).toBe(
      "database_ownership_conflict",
    );
    expect(
      classifyRuntimeFailure("A legacy pstdio.db lock exists. Stop its runtime before removing the legacy lock.").code,
    ).toBe("database_ownership_conflict");
    expect(classifyRuntimeFailure("invalid checkpoint record").code).toBe("database_recovery_failure");
  });

  test("recognizes a database-open failure when PGlite reports an opaque WebAssembly error", () => {
    const message = "Unreachable code should not be executed";
    const output = JSON.stringify({ event: "db.open.failed", err: { message } });

    expect(classifyRuntimeFailure(output).code).toBe("database_recovery_failure");
    expect(classifyRuntimeFailure(message).code).toBe("unexpected_exit");
  });

  test("recognizes database ownership conflicts before database-open failures", () => {
    for (const message of [
      "pstdio.db is in use — refusing to open it a second time",
      "A legacy pstdio.db lock exists. Stop its runtime before removing the legacy lock.",
    ]) {
      const output = JSON.stringify({ event: "db.open.failed", err: { message } });
      expect(classifyRuntimeFailure(output).code).toBe("database_ownership_conflict");
    }
  });

  test("reads a logged startup step as progress, not as a database ownership conflict", () => {
    const output = [
      JSON.stringify({ event: "runtime.startup.phase", phase: "database_locked", elapsedMs: 120 }),
      JSON.stringify({
        event: "db.open.failed",
        msg: "PGlite database failed to open",
        err: { message: "unreachable" },
      }),
    ].join("\n");

    expect(classifyRuntimeFailure(output).code).toBe("database_recovery_failure");
  });
});
