import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionConnectionRequest, ExtensionConnectionsApi } from "pstdio-api-contracts/extension-kernel";
import type { HarnessRegistry } from "pstdio-api-runtime-host";
import { createHarnessRegistry } from "pstdio-api-runtime-host";
import type { RuntimeHarnessRecord } from "pstdio-extensions";
import { failedProcessHandle } from "pstdio-extensions";
import type { ProcessEnvironmentSource } from "../extensions/process-environment/permissions";
import type { EnabledExtensionSource } from "../extensions/project-extension-runtime-snapshot";
import { createHarnessRegistryService } from "./harness-registry-service";
import { createTestHarnessRecord, testHarnessId } from "./test-harness-registry";

// A raw registry whose context never shells out — the caching tests only care
// about identity and detect() call counts, not real harness behavior.
const buildFakeRegistry = (records: RuntimeHarnessRecord[]): HarnessRegistry =>
  createHarnessRegistry(records, (record, options) => ({
    projectId: options?.projectId,
    extensionId: record.extensionId,
    name: record.name,
    process: {
      run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      runOrThrow: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      spawnDetached: async () => ({}),
      spawn: () => failedProcessHandle(new Error("No test process configured.")),
    },
    targetFiles: {
      readText: async () => {
        throw new Error("No test target files configured.");
      },
    },
    net: { findFreePort: async () => 0 },
    connections: {
      oauthStatus: async () => ({ status: "disconnected" as const }),
      callTool: async () => {
        throw new Error("No test connection configured.");
      },
      request: async () => {
        throw new Error("No test connection configured.");
      },
      stream: async function* () {
        yield await Promise.reject(new Error("No test connection configured."));
      },
    },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    state: { get: async () => undefined, set: async () => {}, delete: async () => {} },
  }));

type SourceRow = { source_path: string; source_kind: "local_path" };

const fakeSnapshot = (generation: number, records: RuntimeHarnessRecord[], source?: ProcessEnvironmentSource) =>
  ({
    generation,
    project: { id: "p1", name: "Project", shorthand: "PS" },
    enabledSources: source ? [{ installedSource: source } as EnabledExtensionSource] : [],
    runtime: { harnesses: records },
    stale: null,
  }) as never;

const registeredSource = (name: string): SourceRow => {
  const path = join(tempHome, name);
  mkdirSync(path, { recursive: true });
  return { source_path: path, source_kind: "local_path" };
};

const makeService = (opts: {
  installedSources?: () => SourceRow[];
  snapshot?: () => ReturnType<typeof fakeSnapshot>;
  build?: (input: { paths: Map<string, string> }) => Promise<HarnessRegistry>;
  now?: () => number;
  detectCacheTtlMs?: number;
  createConnectionsApi?: Parameters<typeof createHarnessRegistryService>[0]["createConnectionsApi"];
  processEnvironment?: Parameters<typeof createHarnessRegistryService>[0]["processEnvironment"];
}) =>
  createHarnessRegistryService({
    installedExtensionSourcesService: { list: async () => opts.installedSources?.() ?? [] } as never,
    extensionRuntimeCatalog: {
      get: async () => opts.snapshot?.() ?? fakeSnapshot(1, []),
      subscribeInvalidation: () => () => {},
    } as never,
    buildRegistry: opts.build as never,
    installDefaultExtensions: (async () => {}) as never,
    now: opts.now,
    detectCacheTtlMs: opts.detectCacheTtlMs,
    createConnectionsApi: opts.createConnectionsApi,
    processEnvironment: opts.processEnvironment,
  });

const SCOPE = { projectId: "p1" };
const FAKE_ID = testHarnessId("fake");

let previousPstdioHome: string | undefined;
let tempHome: string;

beforeEach(() => {
  // Point the host scan at an empty home so only the fake DB rows drive the path set.
  previousPstdioHome = process.env.PSTDIO_HOME;
  tempHome = mkdtempSync(join(tmpdir(), "pstdio-harness-cache-home-"));
  process.env.PSTDIO_HOME = tempHome;
});

afterEach(() => {
  if (previousPstdioHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousPstdioHome;
  rmSync(tempHome, { recursive: true, force: true });
});

describe("harness registry host-scope caching", () => {
  test("reuses the built registry while the registered source set is unchanged", async () => {
    let builds = 0;
    const service = makeService({
      installedSources: () => [registeredSource("ext-a")],
      build: async () => {
        builds += 1;
        return buildFakeRegistry([createTestHarnessRecord("fake")]);
      },
    });

    await service.list();
    await service.get(FAKE_ID);
    await service.list();

    expect(builds).toBe(1);
  });

  test("rebuilds when the registered source set changes (install/uninstall)", async () => {
    let builds = 0;
    let sources: SourceRow[] = [registeredSource("ext-a")];
    const service = makeService({
      installedSources: () => sources,
      build: async () => {
        builds += 1;
        return buildFakeRegistry([createTestHarnessRecord("fake")]);
      },
    });

    await service.list();
    sources = [...sources, registeredSource("ext-b")];
    await service.list();

    expect(builds).toBe(2);
  });

  test("invalidate() forces a rebuild on the next call (in-place source reload)", async () => {
    let builds = 0;
    const service = makeService({
      installedSources: () => [registeredSource("ext-a")],
      build: async () => {
        builds += 1;
        return buildFakeRegistry([createTestHarnessRecord("fake")]);
      },
    });

    await service.list();
    service.invalidate();
    await service.list();

    expect(builds).toBe(2);
  });
});

describe("harness registry project scope", () => {
  test.each([
    ["granted", true],
    ["other", false],
  ])("limits process environment grants to the owning harness extension %s", async (name, expected) => {
    // Names starting with PSTDIO_ are reserved and can never be granted.
    const variable = "EXAMPLE_HARNESS_PROCESS_GRANT";
    const previous = process.env[variable];
    process.env[variable] = "harness-grant";
    let observed: boolean | undefined;
    const record = createTestHarnessRecord(name!, {
      provider: {
        detect: async (context) => {
          const result = await context.process.runOrThrow({
            // Granted values are redacted from output, so the child reports whether it got the value.
            command: [
              process.execPath,
              "-e",
              `process.stdout.write(JSON.stringify(process.env.${variable} === "harness-grant"))`,
            ],
          });
          observed = JSON.parse(result.stdout);
          return { available: true };
        },
      },
    });
    // The user allowed the name for the granted extension in this project only.
    const granted = (projectId: string, extensionId: string) =>
      projectId === SCOPE.projectId && extensionId === "pstdio.pstdio-granted" ? [variable] : [];
    const source = {
      extension_id: record.extensionId,
      source_path: `/test/${record.name}`,
      source_hash: "fixture-hash",
      manifest_json: {},
    };
    const service = makeService({
      snapshot: () => fakeSnapshot(1, [record], source),
      processEnvironment: {
        grantedNames: async (projectId, owner) => {
          expect(owner).toBe(source);
          return granted(projectId, owner.extension_id);
        },
        authorize: async (projectId, owner, names) => {
          expect(owner).toBe(source);
          expect(names).toEqual(granted(projectId, owner.extension_id));
          return {
            readCredentials: async () => ({}),
            start: (spawn) => spawn().value,
            release: () => {},
            releaseUnused: () => {},
          };
        },
      },
    });
    try {
      const handle = await service.get(record.id, SCOPE);
      expect(handle).toBeDefined();
      // Grants belong to a project, so the call names one; detection outside a project gets none.
      await handle!.detect(SCOPE);
      expect(observed).toBe(expected);
    } finally {
      await service.dispose();
      if (previous === undefined) delete process.env[variable];
      else process.env[variable] = previous;
    }
  });

  test("logs duplicate harness ids once per catalog generation", async () => {
    const logPath = join(tempHome, "diagnostics.jsonl");
    const logOptions = { PSTDIO_LOG_LEVEL: "warn", PSTDIO_LOG_PATH: logPath, PSTDIO_LOG_TARGETS: "file" };
    const previousOptions = Object.fromEntries(Object.keys(logOptions).map((key) => [key, process.env[key]]));
    Object.assign(process.env, logOptions);
    const records = [createTestHarnessRecord("fake"), createTestHarnessRecord("fake")];
    let snapshot = fakeSnapshot(1, records);
    const service = makeService({ snapshot: () => snapshot });
    const warnings = () =>
      existsSync(logPath)
        ? readFileSync(logPath, "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line))
            .filter((entry) => entry.event === "harness.duplicate_id")
        : [];
    try {
      await service.list(SCOPE);
      await service.get(FAKE_ID, SCOPE);
      expect(warnings().map((entry) => entry.harness_id)).toEqual([FAKE_ID]);

      snapshot = fakeSnapshot(2, records);
      await service.list(SCOPE);
      expect(warnings().map((entry) => entry.harness_id)).toEqual([FAKE_ID, FAKE_ID]);
    } finally {
      await service.dispose();
      for (const [key, value] of Object.entries(previousOptions)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test("gives a project harness only its host-managed connection client", async () => {
    const request = mock(async (_connectionId: string, _input: ExtensionConnectionRequest) => ({
      status: 200,
      headers: {},
      body: { id: "remote-1" },
    }));
    const start = mock(async (ctx: { connections: ExtensionConnectionsApi }) => {
      await ctx.connections.request("control-plane", { method: "POST", path: "/v1/workspaces" });
      return { done: Promise.resolve({ status: "completed" as const }), stop: () => {} };
    });
    const service = makeService({
      snapshot: () => fakeSnapshot(1, [createTestHarnessRecord("remote", { provider: { start } as never })]),
      createConnectionsApi: () => ({
        oauthStatus: async () => ({ status: "disconnected" }),
        callTool: async () => {
          throw new Error("No test connection configured.");
        },
        request: request as unknown as ExtensionConnectionsApi["request"],
        stream: async function* () {
          yield { type: "end" as const };
        },
      }),
    });

    const harness = await service.get(testHarnessId("remote"), SCOPE);
    await harness?.start(
      { prompt: "run", sessionId: "session-1", events: { push: () => {}, getMessages: () => [] } },
      SCOPE,
    );

    expect(request).toHaveBeenCalledWith("control-plane", {
      method: "POST",
      path: "/v1/workspaces",
    });
  });

  test("a new snapshot generation rebuilds the project handles", async () => {
    let snapshot = fakeSnapshot(1, [createTestHarnessRecord("fake")]);
    const service = makeService({ snapshot: () => snapshot });

    expect((await service.list(SCOPE)).map((handle) => handle.id)).toEqual([FAKE_ID]);

    snapshot = fakeSnapshot(2, [createTestHarnessRecord("fake"), createTestHarnessRecord("other")]);
    expect((await service.list(SCOPE)).map((handle) => handle.id)).toEqual([FAKE_ID, testHarnessId("other")]);
  });

  test("memoizes detect() within the TTL window while the snapshot is unchanged", async () => {
    let detects = 0;
    let clock = 0;
    const record = createTestHarnessRecord("fake", {
      provider: {
        detect: () => {
          detects += 1;
          return { available: true };
        },
      },
    });
    const snapshot = fakeSnapshot(1, [record]);
    const service = makeService({
      snapshot: () => snapshot,
      now: () => clock,
      detectCacheTtlMs: 1000,
    });

    const handle = await service.get(FAKE_ID, SCOPE);
    await handle?.detect();
    await handle?.detect();
    expect(detects).toBe(1);

    clock += 1001;
    await handle?.detect();
    expect(detects).toBe(2);
  });
});
