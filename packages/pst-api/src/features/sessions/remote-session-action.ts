import type { RouteConfig } from "@hono/zod-openapi";
import type { DeviceCommand } from "pstdio-api-contracts";
import { createReadBoundary } from "pstdio-extensions";
import { deviceCommandResponse } from "../account/device-command-response";
import type { SessionsRouteDeps } from "./deps";

export const remoteSessionAction = async <R extends RouteConfig>(
  route: R,
  deps: SessionsRouteDeps,
  id: string,
  command: DeviceCommand,
  signal: AbortSignal,
) => {
  const read = createReadBoundary(signal);
  const session = await read(() => deps.personalHistoryService.getSession(id, undefined, { signal }));
  if (!session?.project_id) return undefined;
  const projectId = session.project_id;
  return read(() =>
    deviceCommandResponse(route, deps.accountService, projectId, session.device.id, command, signal, session.device),
  );
};

export const remoteSessionCancellation = <R extends RouteConfig>(
  route: R,
  deps: SessionsRouteDeps,
  id: string,
  status: string,
  signal: AbortSignal,
) =>
  status === "cancelled" ? remoteSessionAction(route, deps, id, { type: "session.interrupt", id }, signal) : undefined;
