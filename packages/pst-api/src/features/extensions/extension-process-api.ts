import { createServer } from "node:net";
import type { ProcessRunInput } from "pstdio-api-contracts/extension-kernel";
import {
  type CommandRunnerEnvironment,
  createExtensionProcessEnvironment,
  createProcessOwner,
  type InvocationScope,
  type ProcessOwner,
} from "pstdio-extensions";
import { redactSensitiveText } from "pstdio-logging";
import { apiLogger } from "../../lib/logger";
import { startProcessChild, watchLease } from "./extension-process-lifetime";
import { createProcessSpawn } from "./extension-process-spawn";
import type { ProcessTarget } from "./extension-targets";
import { resolveProcessEnvironmentCommand } from "./process-command";
import {
  type ProcessEnvironmentLease,
  ProcessEnvironmentPermissionError,
  type ProcessEnvironmentPermissions,
  type ProcessEnvironmentSource,
} from "./process-environment/permissions";
import { redactText } from "./process-output-redaction";

type ProcessSpawner = typeof Bun.spawn;

/**
 * Combined stdout and stderr the host keeps in memory for one command. The API process also
 * hosts the embedded database, so a runaway command must not be allowed to grow without bound.
 */
export const PROCESS_OUTPUT_LIMIT_BYTES = 8 * 1024 * 1024;

const processOutput = (result: { stdout: string; stderr: string }) =>
  [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n");

interface OutputBudget {
  used: number;
}

// Decodes a child stream while charging it against the shared output budget. Reading ends as
// soon as the budget runs out or the host stops the command, so the text never grows past the
// limit and a stopped command stops buffering whatever its children keep writing.
const readWithinBudget = async (
  stream: ReadableStream<Uint8Array>,
  budget: OutputBudget,
  onExceeded: () => void,
  released: Promise<null>,
) => {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let text = "";

  try {
    while (true) {
      const next = await Promise.race([reader.read(), released]);
      if (!next || next.done) break;

      budget.used += next.value.byteLength;
      if (budget.used > PROCESS_OUTPUT_LIMIT_BYTES) {
        onExceeded();
        break;
      }
      text += decoder.decode(next.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  return text + decoder.decode();
};

/**
 * One-shot gate the host uses to stop a running command. `failed` settles after tree cleanup;
 * `released` immediately frees the output readers so nothing waits on a pipe a grandchild
 * is still holding open.
 */
const createStopGate = (kill: () => Promise<void>) => {
  let stopping: Promise<void> | undefined;
  let release: (value: null) => void = () => {};
  let fail: (reason: unknown) => void = () => {};

  const released = new Promise<null>((resolve) => {
    release = resolve;
  });
  const failed = new Promise<never>((_resolve, reject) => {
    fail = reject;
  });
  failed.catch(() => {});

  return {
    released,
    failed,
    get stopped() {
      return stopping !== undefined;
    },
    get finished() {
      return stopping?.catch(() => {});
    },
    stop(reason: unknown) {
      if (stopping) return stopping;
      stopping = kill();
      stopping.then(
        () => fail(reason),
        (error: unknown) => fail(new AggregateError([reason, error], `${String(reason)}\n${String(error)}`)),
      );
      release(null);
      return stopping;
    },
  };
};

export interface ProcessApiOptions {
  extensionId?: string;
  /** Explicit non-secret environment defaults for this host operation. */
  defaultEnvironment?: Record<string, string>;
  /**
   * Authorizes the `envFromHost` names of one child for this invocation. Without it, a child
   * cannot receive host values; host-level probes have no extension grant to use.
   */
  hostEnvironment?: (names: string[]) => Promise<ProcessEnvironmentLease>;
  /**
   * The names the user allowed for a process the host starts for an extension, such as a harness's
   * or a workspace provider's. Such a process gets them without asking, through `hostEnvironment`.
   */
  grantedNames?: () => Promise<string[]>;
  /** Invocation that owns the spawned children. Absent for host-level probes. */
  scope?: InvocationScope;
  resolveCwd?: (input: ProcessRunInput) => Promise<string>;
  /**
   * Where `spawn` runs for a workspace id, or for the invocation's workspace when it is omitted.
   * Absent for host-level probes, whose children run on this device with the cwd they pass.
   */
  resolveTarget?: (workspaceId: string | undefined, signal: AbortSignal) => Promise<ProcessTarget | undefined>;
  /** Owns `spawn` children with call lifetime when there is no invocation scope, such as a harness operation. */
  callOwner?: ProcessOwner;
  /** Owns `spawn` children with extension lifetime, looked up on first use. Without it, extension lifetime is refused. */
  extensionOwner?: () => ProcessOwner | undefined;
  spawner?: ProcessSpawner;
}

/**
 * Grant options for a process the host starts for an extension in a project. Outside a project,
 * such as harness detection at startup, there is no grant to use.
 */
export const hostStartedGrants = (
  permissions: Pick<ProcessEnvironmentPermissions, "grantedNames" | "authorize"> | undefined,
  projectId: string | undefined,
  source: ProcessEnvironmentSource | undefined,
): Pick<ProcessApiOptions, "grantedNames" | "hostEnvironment"> =>
  permissions && projectId && source
    ? {
        grantedNames: () => permissions.grantedNames(projectId, source),
        hostEnvironment: (names) => permissions.authorize(projectId, source, names),
      }
    : {};

export const credentialEnvironment = (
  host: NodeJS.ProcessEnv,
  saved: Record<string, string>,
  platform: NodeJS.Platform,
) => {
  if (platform !== "win32") return { ...host, ...saved };
  const overrides = new Set(Object.keys(saved).map((name) => name.toUpperCase()));
  const inherited = Object.entries(host).filter(([name]) => !overrides.has(name.toUpperCase()));
  return { ...Object.fromEntries(inherited), ...saved };
};

export const createProcessApi = (options: ProcessApiOptions = {}): CommandRunnerEnvironment["process"] => {
  const spawner = options.spawner ?? Bun.spawn;
  const signal = options.scope?.signal;
  let closed = false;
  const ensureActive = () => {
    if (signal?.aborted) throw signal.reason;
    if (closed) throw new Error("Invocation ended before the command could start.");
  };
  const resolveInput = async (input: ProcessRunInput) => {
    ensureActive();
    const resolved = { ...input, envFromHost: input.envFromHost && [...input.envFromHost] };
    const cwd = await options.resolveCwd?.(resolved);
    return { ...resolved, cwd: resolved.cwd ?? cwd };
  };

  // Children outliving the invocation that started them is the leak this owns. The scope
  // stops whatever is still running when the invocation ends, however it ended.
  const running = new Set<(reason: unknown) => Promise<void>>();
  const scopeOwner = options.scope ? createProcessOwner() : undefined;
  options.scope?.register(async () => {
    closed = true;
    await Promise.all([
      scopeOwner?.close(),
      ...[...running].map((stop) => stop(new Error("Invocation ended while the command was still running."))),
    ]);
  });

  // Granted values go into the child's environment only. A child that echoes one does not hand
  // it back to the extension through the result.
  const prepareEnvironment = async (input: ProcessRunInput, active = ensureActive) => {
    // A granted name the host has no value for is skipped rather than failing a host-started process.
    const names = input.envFromHost ?? (await options.grantedNames?.()) ?? [];
    const ungranted = () => ({
      env: { ...options.defaultEnvironment, ...createExtensionProcessEnvironment(process.env, input.env) },
      hide: (text: string) => text,
      granted: [] as string[],
      lease: undefined,
    });
    if (names.length === 0) return ungranted();
    if (!options.hostEnvironment)
      throw new ProcessEnvironmentPermissionError(
        "process_environment_not_granted",
        "envFromHost is only available in a project, to extension commands, hooks, schedules, harnesses and workspace providers.",
      );
    const lease = await options.hostEnvironment(names);
    try {
      const saved = await lease.readCredentials();
      const available =
        input.envFromHost ?? names.filter((name) => process.env[name] !== undefined || Object.hasOwn(saved, name));
      active();
      if (!available.length) {
        lease.release();
        return ungranted();
      }
      const env = {
        ...options.defaultEnvironment,
        ...createExtensionProcessEnvironment(
          credentialEnvironment(process.env, saved, process.platform),
          input.env,
          process.platform,
          available,
        ),
      };
      const requested = new Set(available.map((name) => name.toUpperCase()));
      const secrets = Object.entries(env).flatMap(([name, value]) =>
        requested.has(name.toUpperCase()) && value ? [value] : [],
      );
      const hide = (text: string) => redactText(text, secrets);
      return { env, lease, hide, granted: secrets };
    } catch (error) {
      lease.release();
      throw error;
    }
  };

  const runToCompletion = async (input: ProcessRunInput) => {
    input = await resolveInput(input);
    ensureActive();

    const { env, lease, hide } = await prepareEnvironment(input);
    try {
      ensureActive();
      const result = await runChild(input, env, hide, lease);
      return { ...result, stdout: hide(result.stdout), stderr: hide(result.stderr) };
    } catch (error) {
      lease?.releaseUnused();
      throw error;
    }
  };

  const runChild = async (
    input: ProcessRunInput,
    env: NodeJS.ProcessEnv,
    hide: (text: string) => string,
    lease?: ProcessEnvironmentLease,
  ) => {
    const resolved = resolveProcessEnvironmentCommand(input.command, env, input.cwd);
    const start = () => {
      const started = startProcessChild({
        spawner,
        command: resolved,
        cwd: input.cwd,
        env,
        detached: false,
        trackTree: lease !== undefined,
      });
      const gate = createStopGate(started.stop);
      return {
        value: { started, gate },
        stop: (reason: unknown) => (gate.stopped ? started.stop() : gate.stop(reason)),
      };
    };
    const { started, gate } = lease ? lease.start(start) : start().value;
    watchLease(started.treeExited, lease);
    running.add(gate.stop);

    const timeout =
      input.timeoutMs === undefined
        ? undefined
        : setTimeout(
            () => gate.stop(new Error(`Command timed out after ${input.timeoutMs} ms: ${input.command.join(" ")}`)),
            input.timeoutMs,
          );
    const onAbort = () => gate.stop(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });

    const budget: OutputBudget = { used: 0 };
    const onExceeded = () =>
      gate.stop(
        new Error(
          `Command exceeded the 8 MiB output limit: ${input.command.join(" ")}. Write large output to a file instead.`,
        ),
      );

    const collect = Promise.all([
      readWithinBudget(started.child.stdout as ReadableStream<Uint8Array>, budget, onExceeded, gate.released),
      readWithinBudget(started.child.stderr as ReadableStream<Uint8Array>, budget, onExceeded, gate.released),
      started.exited,
    ]).then(
      ([stdout, stderr, exitCode]) => (gate.stopped ? gate.failed : { exitCode, stdout, stderr }),
      (error: unknown) => (gate.stopped ? gate.failed : Promise.reject(error)),
    );
    collect.catch(() => {});

    try {
      const result = await Promise.race([collect, gate.failed]);
      if (result.exitCode !== 0 && options.extensionId) {
        const secrets = Object.values(env).filter((value): value is string => Boolean(value));
        apiLogger.error(
          {
            event: "extension.process.failed",
            extensionId: options.extensionId,
            exitCode: result.exitCode,
            stderr: redactSensitiveText(hide(result.stderr), secrets, 4096).trim(),
          },
          "Extension subprocess exited unsuccessfully.",
        );
      }
      return result;
    } finally {
      await gate.finished;
      running.delete(gate.stop);
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
    }
  };

  const api: CommandRunnerEnvironment["process"] = {
    spawn: createProcessSpawn({
      owner: (lifetime) => (lifetime === "extension" ? options.extensionOwner?.() : (scopeOwner ?? options.callOwner)),
      ensureActive,
      // Without workspace routing, such as in a provider callback, a child starts where `run` would.
      resolveTarget:
        options.resolveTarget ??
        (options.resolveCwd
          ? async () => ({ kind: "local", root: await options.resolveCwd!({ command: [] }) })
          : undefined),
      prepareEnvironment,
      spawner,
    }),
    run: runToCompletion,
    async runOrThrow(input) {
      const result = await runToCompletion(input);
      if (result.exitCode === 0) return result;

      throw new Error(processOutput(result) || `Command failed: ${input.command.join(" ")}`);
    },
    async spawnDetached(input) {
      input = await resolveInput(input);
      ensureActive();
      const { env, lease } = await prepareEnvironment(input);
      try {
        ensureActive();
        const resolved = resolveProcessEnvironmentCommand(input.command, env, input.cwd);
        const start = () => {
          const child = startProcessChild({
            spawner,
            command: resolved,
            cwd: input.cwd,
            env,
            detached: true,
            trackTree: lease !== undefined,
          });
          return { value: child, stop: child.stop };
        };
        const child = lease ? lease.start(start) : start().value;
        child.child.unref();
        watchLease(child.treeExited, lease);
        return { pid: await child.pid };
      } catch (error) {
        lease?.releaseUnused();
        throw error;
      }
    },
  };

  return api;
};

export const findFreePort = (host = "127.0.0.1") =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to allocate a free port")));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
