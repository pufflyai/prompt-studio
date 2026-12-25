import { hostname } from "node:os";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { CreateAppInput } from "./app-contracts";
import { registerApi } from "./app-routing";
import { createRuntimeRouteDeps } from "./app-runtime-control";
import type { RouteDeps } from "./features/deps";
import { runtimeOperationOrigin } from "./features/performance/operation-origin";
import { listBlockedProjectFolders } from "./features/runtime/folder-access";
import type { RuntimeRouteDeps } from "./features/runtime/routes";
import { EventBus } from "./features/sync/event-bus";
import { createRequestQuietPeriod } from "./request-quiet-period";
import type { AppBindings } from "./types";

// A runtime accepts its token and its own browser session secret as bearer credentials.
const apiSecurity = (host: CreateAppInput["host"], runtime: RuntimeRouteDeps | undefined) => {
  if (runtime)
    return { token: runtime.host.token, origin: runtime.host.origin, browserSessions: runtime.browserSessions };
  return host.kind === "standalone" && host.token ? { token: host.token } : undefined;
};

export const registerAppRuntime = (
  app: OpenAPIHono<AppBindings>,
  deps: RouteDeps,
  input: CreateAppInput,
  runtime: Parameters<typeof createRuntimeRouteDeps>[0],
) => {
  const hostDeps = createRuntimeRouteDeps(runtime);
  const runtimeDeps = hostDeps && { ...hostDeps, blockedFolders: () => listBlockedProjectFolders(deps) };
  if (runtimeDeps) deps.runtime = runtimeDeps;
  registerApi(app, deps, {
    security: apiSecurity(input.host, runtimeDeps),
    terminalOrigins: input.config.transport.terminalOrigins,
  });
};

export const localDevice = (environmentId: string) => ({
  deviceId: environmentId,
  get deviceName() {
    return hostname();
  },
});
export const createAppTransport = (input: CreateAppInput) => {
  const runtimeHost = input.host.kind === "runtime" ? input.host.runtime : undefined;
  const app = new OpenAPIHono<AppBindings>();
  const requestQuietPeriod = createRequestQuietPeriod();
  app.use("*", requestQuietPeriod.observe);
  app.use("*", runtimeOperationOrigin);

  const storageRoot = input.config.storage.root;

  const eventBus = new EventBus({ bufferSize: input.config.sync.eventBufferSize, desktopKey: runtimeHost?.token });
  return { runtimeHost, app, requestQuietPeriod, storageRoot, eventBus };
};
