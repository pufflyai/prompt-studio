import { describe, expect, it, mock } from "bun:test";
import type { HarnessSession, HarnessStartInput } from "pst-api-contracts";
import type { HarnessContext, HarnessProvider } from "pst-api-contracts/extension-kernel";
import type { RuntimeHarnessRecord } from "pst-extensions";
import { failedProcessHandle } from "pst-extensions";
import { createHarnessRegistry } from "./harness-registry";

const session = (overrides?: Partial<HarnessSession>): HarnessSession => ({
  done: Promise.resolve({ status: "completed" }),
  stop: () => {},
  ...overrides,
});

const buildContext = (record: RuntimeHarnessRecord, options?: { projectId?: string }): HarnessContext => ({
  projectId: options?.projectId,
  extensionId: record.extensionId,
  name: record.name,
  process: {
    run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    runOrThrow: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    spawnDetached: async () => ({ pid: 1 }),
    spawn: () => failedProcessHandle(new Error("No test process configured.")),
  },
  targetFiles: {
    readText: async () => {
      throw new Error("No test target files configured.");
    },
  },
  net: { findFreePort: async () => 0 },
  connections: {
    oauthStatus: async () => ({ status: "disconnected" }),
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
});

const record = (overrides?: Partial<HarnessProvider>, id = "fake"): RuntimeHarnessRecord => {
  const provider: HarnessProvider = {
    id,
    ref: { kind: "harness", id },
    label: { $l10n: `harness.${id}`, default: id },
    capabilities: () => ["SessionReattach"],
    start: () => session(),
    resume: () => session(),
    ...overrides,
  };
  return {
    id: `pstdio.pstdio-${id}.harness.${id}`,
    localId: id,
    extensionId: `pstdio.pstdio-${id}`,
    name: `pstdio-${id}`,
    sourcePath: `/fake/pstdio-${id}/extension.ts`,
    provider,
  };
};

const startInput: HarnessStartInput = {
  prompt: "hello",
  sessionId: "session-1",
  events: { push: () => {}, getMessages: () => [] },
};

it("a failing command observer cannot strand sibling watches, providers or reentrant disposal", async () => {
  const released: string[] = [];
  const disposed: string[] = [];
  let reentrant: Promise<void> | undefined;
  let number = 0;
  const entries = ["a", "b"].map((name) =>
    record(
      {
        watchCommandState: () => {
          const id = `${name}-${++number}`;
          return () => {
            released.push(id);
            if (id === "a-1") {
              reentrant = registry.list()[0]!.dispose();
              throw new Error("Observer release failed");
            }
          };
        },
        dispose: () => {
          disposed.push(name);
        },
      },
      name,
    ),
  );
  const registry = createHarnessRegistry(entries, buildContext);
  await registry.list()[0]!.watchCommandState!({ sessionId: "s" }, () => {});
  await registry.list()[0]!.watchCommandState!({ sessionId: "s" }, () => {});
  await registry.list()[1]!.watchCommandState!({ sessionId: "s" }, () => {});
  await expect(registry.dispose()).rejects.toThrow("cleanup failed");
  await reentrant?.catch(() => {});
  expect(released).toEqual(["a-1", "a-2", "b-3"]);
  expect(disposed.sort()).toEqual(["a", "b"]);
});

describe("harness detection isolation", () => {
  it("isolates a throwing detection provider from healthy harnesses", async () => {
    const registry = createHarnessRegistry(
      [
        record(
          {
            detect: () => {
              throw new Error("broken provider");
            },
          },
          "broken",
        ),
        record({ detect: () => ({ available: true }) }, "healthy"),
      ],
      buildContext,
    );
    expect(await Promise.all(registry.list().map((handle) => handle.detect()))).toEqual([
      { available: false, inconclusive: true, reason: expect.stringMatching(/\S/) },
      { available: true },
    ]);
  });

  it("bounds a provider that never completes its detection", async () => {
    const registry = createHarnessRegistry(
      [
        record({ detect: () => new Promise(() => {}) }, "hanging"),
        record({ detect: () => ({ available: true }) }, "healthy"),
      ],
      buildContext,
    );
    expect(await Promise.all(registry.list().map((handle) => handle.detect()))).toEqual([
      { available: false, inconclusive: true, reason: expect.stringMatching(/\S/) },
      { available: true },
    ]);
  });

  it("keeps the reason a provider gives for being unavailable", async () => {
    const detection = { available: false, version: "0.1.0", reason: "The CLI is too old." };
    const registry = createHarnessRegistry([record({ detect: () => detection })], buildContext);
    expect(await registry.list()[0].detect()).toEqual(detection);
  });
});

describe("createHarnessRegistry", () => {
  it("requires provider recovery before exposing native history", () => {
    expect(() => createHarnessRegistry([record({ getMessages: () => [] })], buildContext)).toThrow("recoverMessages");
    const recovery = mock(
      (_ctx: HarnessContext, input: { knownMessages: readonly import("pst-api-contracts").SessionMessage[] }) => ({
        kind: "recovered" as const,
        messages: [...input.knownMessages],
      }),
    );
    const registry = createHarnessRegistry(
      [record({ getMessages: () => [], recoverMessages: recovery })],
      buildContext,
    );
    expect(registry.list()[0].supportsHistory).toBe(true);
  });
  it("resolves handles by namespaced id and lists them", async () => {
    const registry = createHarnessRegistry([record()], buildContext);

    expect(registry.list().map((handle) => handle.id)).toEqual(["pstdio.pstdio-fake.harness.fake"]);
    expect(registry.get("pstdio.pstdio-fake.harness.fake")?.localId).toBe("fake");
    expect(registry.get("pstdio.pstdio-fake.harness.fake")?.cwdRequirement).toBe("required");
    expect(registry.get("fake")).toBeNull();
  });

  it("preserves an optional cwd requirement", () => {
    const registry = createHarnessRegistry([record({ cwdRequirement: "optional" })], buildContext);

    expect(registry.get("pstdio.pstdio-fake.harness.fake")?.cwdRequirement).toBe("optional");
  });

  it("builds a context carrying the extension identity and project of the call", async () => {
    let seen: HarnessContext | undefined;
    const registry = createHarnessRegistry(
      [
        record({
          start: (ctx) => {
            seen = ctx;
            return session();
          },
        }),
      ],
      buildContext,
    );

    await registry.get("pstdio.pstdio-fake.harness.fake")?.start(startInput, { projectId: "p1" });

    expect(seen?.extensionId).toBe("pstdio.pstdio-fake");
    expect(seen?.projectId).toBe("p1");
  });

  it("defaults detect to available and listModels to empty for providers without them", async () => {
    const registry = createHarnessRegistry([record()], buildContext);
    const handle = registry.get("pstdio.pstdio-fake.harness.fake")!;

    expect(await handle.detect()).toEqual({ available: true });
    expect(await handle.listModels()).toEqual([]);
  });

  it("settles done to failed when a provider's done rejects", async () => {
    const registry = createHarnessRegistry(
      [record({ start: () => session({ done: Promise.reject(new Error("boom")) }) })],
      buildContext,
    );

    const started = await registry.get("pstdio.pstdio-fake.harness.fake")!.start(startInput);

    expect(await started.done).toEqual({ status: "failed" });
  });

  it("settles done to failed when a provider resolves a malformed exit", async () => {
    const registry = createHarnessRegistry(
      [record({ start: () => session({ done: Promise.resolve({} as never) }) })],
      buildContext,
    );

    const started = await registry.get("pstdio.pstdio-fake.harness.fake")!.start(startInput);

    expect(await started.done).toEqual({ status: "failed" });
  });

  it("rejects reattach for providers without it and reports reattach support", async () => {
    const registry = createHarnessRegistry([record()], buildContext);
    const handle = registry.get("pstdio.pstdio-fake.harness.fake")!;

    expect(handle.supportsReattach).toBe(false);
    expect(
      handle.reattach({ sessionId: "s", agentSessionId: "a", events: { push: () => {}, getMessages: () => [] } }),
    ).rejects.toThrow("does not support reattach");
  });

  it("keeps the last record and reports duplicates on namespaced id collisions", async () => {
    let started = "";
    const first = record({
      start: () => {
        started = "first";
        return session();
      },
    });
    const second = record({
      start: () => {
        started = "second";
        return session();
      },
    });

    const registry = createHarnessRegistry([first, second], buildContext);
    await registry.get("pstdio.pstdio-fake.harness.fake")!.start(startInput);

    expect(registry.duplicates).toEqual(["pstdio.pstdio-fake.harness.fake"]);
    expect(registry.list()).toHaveLength(1);
    expect(started).toBe("second");
  });

  it("exposes harness params and forwards valid params to start", async () => {
    const start = mock((_ctx: HarnessContext, _input: HarnessStartInput) => session());
    const params = {
      effort: {
        type: "select" as const,
        defaultValue: "low",
        options: [
          { label: "Low", value: "low" },
          { label: "High", value: "high" },
        ],
      },
      dryRun: { type: "boolean" as const, defaultValue: false },
    };
    const registry = createHarnessRegistry([record({ params, start })], buildContext);
    const handle = registry.get("pstdio.pstdio-fake.harness.fake")!;

    expect(handle.params).toEqual(params);

    await handle.start({ ...startInput, params: { effort: "high", dryRun: true } });

    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]?.[1].params).toEqual({ effort: "high", dryRun: true });
  });

  it("rejects invalid harness params before invoking start", async () => {
    const start = mock((_ctx: HarnessContext, _input: HarnessStartInput) => session());
    const registry = createHarnessRegistry(
      [
        record({
          params: {
            effort: {
              type: "select" as const,
              options: [
                { label: "Low", value: "low" },
                { label: "High", value: "high" },
              ],
            },
          },
          start,
        }),
      ],
      buildContext,
    );

    await expect(
      registry.get("pstdio.pstdio-fake.harness.fake")!.start({ ...startInput, params: { effort: "medium" } }),
    ).rejects.toThrow('Harness param "effort"');
    expect(start).not.toHaveBeenCalled();
  });

  it("validates params against the selected model metadata", async () => {
    const start = mock((_ctx: HarnessContext, _input: HarnessStartInput) => session());
    const registry = createHarnessRegistry(
      [
        record({
          params: {
            effort: {
              type: "select" as const,
              options: [
                { label: "Low", value: "low" },
                { label: "High", value: "high" },
              ],
            },
          },
          listModels: () => [
            { id: "small", paramOverrides: { effort: null } },
            {
              id: "large",
              paramOverrides: {
                effort: {
                  type: "select" as const,
                  options: [{ label: "High", value: "high" }],
                },
              },
            },
          ],
          start,
        }),
      ],
      buildContext,
    );
    const handle = registry.get("pstdio.pstdio-fake.harness.fake")!;

    await expect(handle.start({ ...startInput, model: "small", params: { effort: "low" } })).rejects.toThrow(
      'Harness param "effort" is not declared.',
    );
    await expect(handle.start({ ...startInput, model: "large", params: { effort: "low" } })).rejects.toThrow(
      'Harness param "effort"',
    );
    await handle.start({ ...startInput, model: "large", params: { effort: "high" } });

    expect(start).toHaveBeenCalledTimes(1);
  });

  it("rejects missing required harness params before invoking start", async () => {
    const start = mock((_ctx: HarnessContext, _input: HarnessStartInput) => session());
    const registry = createHarnessRegistry(
      [
        record({
          params: {
            mode: {
              type: "select" as const,
              required: true,
              options: [
                { label: "Agent", value: "agent" },
                { label: "Plan", value: "plan" },
              ],
            },
          },
          start,
        }),
      ],
      buildContext,
    );

    await expect(registry.get("pstdio.pstdio-fake.harness.fake")!.start({ ...startInput, params: {} })).rejects.toThrow(
      'Harness param "mode" is required.',
    );
    expect(start).not.toHaveBeenCalled();
  });
});

describe("harness skills layout", () => {
  it("normalizes a declared skills layout, defaulting globalDir to dir", () => {
    const registry = createHarnessRegistry([record({ skills: { dir: ".claude/skills" } })], buildContext);

    expect(registry.get("pstdio.pstdio-fake.harness.fake")?.skills).toEqual({
      dir: ".claude/skills",
      globalDir: ".claude/skills",
    });
  });

  it("keeps a distinct globalDir", () => {
    const registry = createHarnessRegistry(
      [record({ skills: { dir: ".agents/skills", globalDir: ".config/agents/skills" } })],
      buildContext,
    );

    expect(registry.get("pstdio.pstdio-fake.harness.fake")?.skills).toEqual({
      dir: ".agents/skills",
      globalDir: ".config/agents/skills",
    });
  });

  it("exposes null skills when the provider declares none or an empty dir", () => {
    const registry = createHarnessRegistry([record(), record({ skills: { dir: "" } }, "other")], buildContext);

    expect(registry.get("pstdio.pstdio-fake.harness.fake")?.skills).toBeNull();
    expect(registry.get("pstdio.pstdio-other.harness.other")?.skills).toBeNull();
  });
});

it("retirement rejects account startup while its awaited context is being delivered", async () => {
  const authenticate = mock(async () => {});
  const source = record({ authenticate });
  const context = Promise.withResolvers<HarnessContext>();
  const registry = createHarnessRegistry([source], () => context.promise);
  const handle = registry.get(source.id)!;
  const result = handle.authenticate!(
    { action: "login" },
    { signal: new AbortController().signal, emit: async () => {}, request: async () => "" },
  ).then(
    () => "started",
    () => "retired",
  );
  const closing = Promise.withResolvers<void>();
  context.resolve(buildContext(source));
  queueMicrotask(() => {
    void handle.dispose().then(closing.resolve, closing.reject);
  });
  await closing.promise;
  expect(await result).toBe("retired");
  expect(authenticate).not.toHaveBeenCalled();
  await registry.dispose();
});

it("retirement stops a sign-in's own child before waiting for the sign-in to finish", async () => {
  const exited = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const child = {
    id: "login-child",
    started: Promise.resolve(),
    exited: exited.promise,
    write: async () => {},
    end: async () => {},
    kill: async () => exited.resolve({ code: null, signal: "SIGTERM" }),
    events: () => ({ [Symbol.asyncIterator]: async function* () {} }),
  };
  const entered = Promise.withResolvers<void>();
  const source = record({
    authenticate: async (context) => {
      const login = context.process.spawn({ command: ["login"] });
      entered.resolve();
      await login.exited;
    },
  });
  const registry = createHarnessRegistry([source], (record, options) => ({
    ...buildContext(record, options),
    process: { ...buildContext(record, options).process, spawn: () => child as never },
  }));
  const handle = registry.get(source.id)!;
  const signingIn = handle.authenticate!(
    { action: "login" },
    { signal: new AbortController().signal, emit: async () => {}, request: async () => "" },
  ).catch(() => {});
  await entered.promise;
  const retired = await Promise.race([handle.dispose().then(() => "retired"), Bun.sleep(2_000).then(() => "stuck")]);
  expect(retired).toBe("retired");
  await signingIn;
  await registry.dispose();
});

it("retirement does not wait for a sign-in until the instance's own children are stopped", async () => {
  const exited = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const entered = Promise.withResolvers<void>();
  const source = record({
    // The sign-in waits on a child that only the harness instance's owner stops.
    authenticate: async () => {
      entered.resolve();
      await exited.promise;
    },
  });
  const registry = createHarnessRegistry([source], (record, options, owner) => {
    owner.adopt({ exited: exited.promise, kill: async () => exited.resolve({ code: null, signal: "SIGTERM" }) });
    return buildContext(record, options);
  });
  const handle = registry.get(source.id)!;
  const signingIn = handle.authenticate!(
    { action: "login" },
    { signal: new AbortController().signal, emit: async () => {}, request: async () => "" },
  ).catch(() => {});
  await entered.promise;
  const retired = await Promise.race([handle.dispose().then(() => "retired"), Bun.sleep(2_000).then(() => "stuck")]);
  expect(retired).toBe("retired");
  await signingIn;
  await registry.dispose();
});

it.each([
  "dispose",
  "watch",
] as const)("retirement stops the owned child before waiting for provider %s", async (kind) => {
  const exited = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const entered = Promise.withResolvers<void>();
  const stop = mock(async () => exited.resolve({ code: null, signal: "SIGTERM" }));
  const source = record(
    kind === "dispose"
      ? {
          dispose: async () => {
            entered.resolve();
            await exited.promise;
          },
        }
      : {
          watchCommandState: async () => {
            entered.resolve();
            await exited.promise;
            return () => {};
          },
        },
  );
  const registry = createHarnessRegistry([source], (entry, options, owner) => {
    owner.adopt({ exited: exited.promise, kill: stop });
    return buildContext(entry, options);
  });
  const handle = registry.get(source.id)!;
  let watching: Promise<unknown> | undefined;
  if (kind === "watch") {
    watching = handle.watchCommandState!({ sessionId: "session" }, () => {}).catch(() => {});
    await entered.promise;
  } else {
    await handle.capabilities();
  }
  const retiring = handle.dispose();
  try {
    await entered.promise;
    const outcome = await Promise.race([retiring.then(() => "retired"), Bun.sleep(1_000).then(() => "held")]);
    expect(outcome).toBe("retired");
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    exited.resolve({ code: null, signal: null });
    await retiring.catch(() => {});
    await watching;
  }
});

it("reports an instance stop failure while provider disposal still waits for its child", async () => {
  const exited = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const entered = Promise.withResolvers<void>();
  const failure = new Error("The fixture child did not stop.");
  const source = record({
    dispose: async () => {
      entered.resolve();
      await exited.promise;
    },
  });
  const registry = createHarnessRegistry([source], (entry, options, owner) => {
    owner.adopt({
      exited: exited.promise,
      kill: async () => {
        throw failure;
      },
    });
    return buildContext(entry, options);
  });
  const handle = registry.get(source.id)!;
  await handle.capabilities();
  const retirement = handle.dispose().catch((error: unknown) => error);
  try {
    await entered.promise;
    const outcome = await Promise.race([retirement, Bun.sleep(1_000).then(() => "held")]);
    expect(outcome).toMatchObject({
      message: `Harness cleanup failed: ${source.id}`,
      errors: [{ message: "Owned process cleanup failed.", errors: [failure] }],
    });
  } finally {
    exited.resolve({ code: null, signal: null });
    await retirement;
  }
});

it("reports a failed instance stop without waiting for a sign-in that still needs the child", async () => {
  const exited = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const entered = Promise.withResolvers<void>();
  const failure = new Error("The fixture child did not stop.");
  const source = record({
    authenticate: async () => {
      entered.resolve();
      await exited.promise;
    },
  });
  const registry = createHarnessRegistry([source], (record, options, owner) => {
    owner.adopt({
      exited: exited.promise,
      async kill() {
        throw failure;
      },
    });
    return buildContext(record, options);
  });
  const handle = registry.get(source.id)!;
  const signingIn = handle.authenticate!(
    { action: "login" },
    { signal: new AbortController().signal, emit: async () => {}, request: async () => "" },
  );
  await entered.promise;
  const disposal = handle.dispose().catch((error: unknown) => error);
  try {
    expect(await Promise.race([disposal, Bun.sleep(100).then(() => "pending")])).toMatchObject({
      message: `Harness cleanup failed: ${source.id}`,
      errors: [{ message: "Owned process cleanup failed.", errors: [failure] }],
    });
  } finally {
    exited.resolve({ code: null, signal: null });
    await signingIn;
    await disposal;
  }
});

it("answers a prompt outside a session only when the harness supports it", async () => {
  const input = { prompt: "Ship it?", model: "small" };
  const generateText = mock(async () => ({ text: "Yes" }));
  const registry = createHarnessRegistry([record({ generateText }), record({}, "other")], buildContext);
  const supported = registry.get("pstdio.pstdio-fake.harness.fake")!;
  const unsupported = registry.get("pstdio.pstdio-other.harness.other")!;

  expect(supported.supportsTextGeneration).toBe(true);
  expect(await supported.generateText(input)).toEqual({ text: "Yes" });
  expect(unsupported.supportsTextGeneration).toBe(false);
  await expect(unsupported.generateText(input)).rejects.toThrow("cannot answer a prompt outside a session");
});
