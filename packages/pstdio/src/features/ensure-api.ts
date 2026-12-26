import { randomUUID } from "node:crypto";
import { isPgliteCheckpointFailure, pgliteRecoverySteps } from "pst-api/runtime";
import { createLogger, resolveDefaultLogPath } from "pst-logging";
import { resolvePstRuntimeDescriptorPath } from "pst-paths";
import { runApi as defaultRunApi, shouldAutoStartApi } from "@/adapters/cli/dashboard/api";
import {
  isHealthy as defaultIsHealthy,
  waitForHealthy as defaultWaitForHealthy,
} from "@/adapters/cli/dashboard/health-check";
import { resolveDefaultDbPath } from "@/adapters/cli/dashboard/state-paths";
import { readStartupDiagnostics, resolveStartupLogOffset } from "./api-startup-diagnostics";
import { warnAboutBlockedFolders } from "./runtime/blocked-folder-warning";
import {
  discoverRuntime as defaultDiscoverRuntime,
  type RuntimeDescriptor,
  type RuntimeDiscovery,
} from "./runtime/runtime-descriptor";
import { resolveAutostartEnvironment } from "./runtime/runtime-environment";

/**
 * Ensures the pst API server is running before CLI commands that need it.
 *
 * Checks the /healthz endpoint first — if the API is already up, returns immediately.
 * Otherwise spawns a detached API process in the background and waits until it becomes
 * healthy. Throws if the API cannot be started.
 *
 * Dependencies are injected so the module can be tested without spawning real processes.
 */

export type EnsureApiDeps = {
  isHealthy: typeof defaultIsHealthy;
  waitForHealthy: typeof defaultWaitForHealthy;
  runApi: typeof defaultRunApi;
  discoverRuntime?: (path: string) => Promise<RuntimeDiscovery>;
  resolveDescriptorPath?: () => string;
  sleep?: (milliseconds: number) => Promise<void>;
  warnBlockedFolders?: (started: RuntimeDescriptor) => Promise<void>;
  resolveEnvironment?: () => Promise<NodeJS.ProcessEnv>;
};

const defaultDeps: EnsureApiDeps = {
  isHealthy: defaultIsHealthy,
  waitForHealthy: defaultWaitForHealthy,
  runApi: defaultRunApi,
};

const API_HEALTH_TIMEOUT_MS = 15_000;
const RUNTIME_DISCOVERY_INTERVAL_MS = 50;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const startupLogger = () => createLogger({ component: "ensure-api", service: "pstdio", sync: true });

type ApiChild = NonNullable<ReturnType<EnsureApiDeps["runApi"]>>["child"];

class ApiChildStartupError extends Error {}

const monitorApiChild = (child: ApiChild, controller: AbortController) => {
  let failure: ApiChildStartupError | null = null;
  const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
    const signalReason = signal ? `signal ${signal}` : "an unknown status";
    const reason = code !== null ? `code ${code}` : signalReason;
    failure = new ApiChildStartupError(`API process exited with ${reason} before becoming healthy.`);
    rejectFailure?.(failure);
    controller.abort();
  };
  const onError = (error: Error) => {
    failure = new ApiChildStartupError(`API process failed before becoming healthy: ${error.message}`);
    rejectFailure?.(failure);
    controller.abort();
  };
  let rejectFailure: ((error: ApiChildStartupError) => void) | undefined;
  const promise = child.once
    ? new Promise<never>((_resolve, reject) => {
        rejectFailure = reject;
        child.once?.("exit", onExit);
        child.once?.("error", onError);
      })
    : new Promise<never>(() => {});

  const dispose = () => {
    child.off?.("exit", onExit);
    child.off?.("error", onError);
  };

  return { dispose, failure: () => failure, promise };
};

const checkpointRecoveryHint = (output: string) => {
  if (!isPgliteCheckpointFailure(output)) return "";

  const dbPath = process.env.PSTDIO_DB_PATH ?? resolveDefaultDbPath();
  return `\nDetected a PGlite checkpoint/WAL startup failure at ${dbPath}. ${pgliteRecoverySteps(dbPath)}.`;
};

const formatStartupDiagnostics = (diagnostics: string) =>
  diagnostics ? `\nAPI startup diagnostics:\n${diagnostics}${checkpointRecoveryHint(diagnostics)}` : "";

const apiStartupError = (detail: string, data: Record<string, unknown> = {}) => {
  const error = new Error(`Could not start the pst API. ${detail} Logs: ${resolveDefaultLogPath()}`);
  startupLogger().error({ ...data, event: "api.autostart.failed", message: error.message }, "API auto-start failed");
  return error;
};

const matchesConfiguredRuntime = (apiUrl: string, runtimeOrigin: string) => {
  try {
    const configured = new URL(apiUrl);
    const runtime = new URL(runtimeOrigin);
    const sameHost =
      configured.hostname === runtime.hostname ||
      (LOOPBACK_HOSTS.has(configured.hostname) && LOOPBACK_HOSTS.has(runtime.hostname));
    return configured.protocol === runtime.protocol && configured.port === runtime.port && sameHost;
  } catch {
    return false;
  }
};

const publishConfiguredRuntimeToken = async (apiUrl: string, deps: EnsureApiDeps) => {
  const descriptorPath = (deps.resolveDescriptorPath ?? resolvePstRuntimeDescriptorPath)();
  const discovery = await (deps.discoverRuntime ?? defaultDiscoverRuntime)(descriptorPath);
  if (discovery.state !== "healthy" || !matchesConfiguredRuntime(apiUrl, discovery.descriptor.origin)) return;
  process.env.PSTDIO_API_TOKEN = discovery.descriptor.token;
  return discovery.descriptor;
};

export const ensureApi = async (apiUrl?: string, deps: EnsureApiDeps = defaultDeps) => {
  if (!apiUrl) return ensureDescriptorRuntime(deps);

  const healthUrl = `${apiUrl}/healthz`;

  if (await deps.isHealthy(healthUrl)) {
    return publishConfiguredRuntimeToken(apiUrl, deps);
  }

  // A local API cannot answer for another machine, so starting one would only hide the outage.
  if (!LOOPBACK_HOSTS.has(new URL(apiUrl).hostname)) {
    throw new Error(`Cannot reach the Prompt Studio API at ${apiUrl}. Check that it is running and reachable.`);
  }

  if (!shouldAutoStartApi(process.env)) {
    throw apiStartupError("API auto-start is disabled (PSTDIO_DISABLE_API_AUTO_START=1); run `pst serve`.");
  }

  const autostartId = randomUUID();
  const logPath = resolveDefaultLogPath();
  const logOffset = resolveStartupLogOffset(logPath);
  let result: ReturnType<EnsureApiDeps["runApi"]>;
  try {
    result = deps.runApi(process.cwd(), {
      stdio: "ignore",
      detached: true,
      env: { ...process.env, PSTDIO_AUTOSTART_ID: autostartId },
    });
  } catch (error) {
    throw apiStartupError(`API process failed to spawn: ${errorMessage(error)}. Run \`pst serve\`.`);
  }

  if (!result) {
    throw apiStartupError("API process could not be launched; run `pst serve`.");
  }

  const controller = new AbortController();
  const childMonitor = monitorApiChild(result.child, controller);
  try {
    await Promise.race([
      deps.waitForHealthy({ url: healthUrl, timeoutMs: API_HEALTH_TIMEOUT_MS, signal: controller.signal }),
      childMonitor.promise,
    ]);
    childMonitor.dispose();
    return await publishConfiguredRuntimeToken(apiUrl, deps);
  } catch (error) {
    controller.abort();
    childMonitor.dispose();
    const childFailure = childMonitor.failure();
    if (!childFailure) result.child.kill?.();

    const failure = childFailure ?? error;
    const diagnostics = readStartupDiagnostics({ autostartId, logPath, offset: logOffset });
    const detail = childFailure ? childFailure.message : `API did not become healthy in 15s. ${errorMessage(failure)}`;
    throw apiStartupError(`${detail}${formatStartupDiagnostics(diagnostics)}`, {
      autostartId,
      diagnostics,
    });
  }
};

const publishRuntime = (descriptor: RuntimeDescriptor) => {
  process.env.PSTDIO_API_URL = descriptor.origin;
  process.env.PSTDIO_API_TOKEN = descriptor.token;
  return descriptor;
};

const unsafeRuntimeError = (reason: Extract<RuntimeDiscovery, { state: "unsafe" }>["reason"]) => {
  const detail = reason === "invalid_descriptor" ? "descriptor is invalid" : "ownership is uncertain";
  return apiStartupError(`Runtime ${detail}; refusing to start a competing database owner.`);
};

const ensureDescriptorRuntime = async (deps: EnsureApiDeps) => {
  const descriptorPath = (deps.resolveDescriptorPath ?? resolvePstRuntimeDescriptorPath)();
  const discover = deps.discoverRuntime ?? defaultDiscoverRuntime;
  const sleep = deps.sleep ?? Bun.sleep;
  const initial = await discover(descriptorPath);
  if (initial.state === "healthy") return publishRuntime(initial.descriptor);
  if (initial.state === "unsafe") throw unsafeRuntimeError(initial.reason);

  if (!shouldAutoStartApi(process.env)) {
    throw apiStartupError("API auto-start is disabled (PSTDIO_DISABLE_API_AUTO_START=1); run `pst serve`.");
  }

  const autostartId = randomUUID();
  const env = await (deps.resolveEnvironment ?? resolveAutostartEnvironment)();
  let result: ReturnType<EnsureApiDeps["runApi"]>;
  try {
    result = deps.runApi(process.cwd(), {
      stdio: "ignore",
      detached: true,
      env: { ...env, PSTDIO_AUTOSTART_ID: autostartId },
    });
  } catch (error) {
    throw apiStartupError(`Runtime process failed to spawn: ${errorMessage(error)}. Run \`pst serve\`.`);
  }
  if (!result) throw apiStartupError("Runtime process could not be launched; run `pst serve`.");

  const deadline = Date.now() + API_HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const discovery = await discover(descriptorPath);
    if (discovery.state === "healthy") {
      await (deps.warnBlockedFolders ?? warnAboutBlockedFolders)(discovery.descriptor);
      return publishRuntime(discovery.descriptor);
    }
    if (discovery.state === "unsafe") throw unsafeRuntimeError(discovery.reason);
    await sleep(RUNTIME_DISCOVERY_INTERVAL_MS);
  }

  result.child.kill?.();
  throw apiStartupError("Runtime did not publish a healthy descriptor in 15s.", { autostartId });
};
