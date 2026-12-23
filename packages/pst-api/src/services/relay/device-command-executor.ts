import { OpenAPIHono } from "@hono/zod-openapi";
import type { SessionStarter, WorkbenchOrigin } from "pst-api-contracts";
import { type DeviceCommand, deviceCommandSchema } from "pst-api-contracts";
import { createDeviceResultPacer } from "pst-sync/relay";
import { type Json, jsonSchema } from "pst-sync-contracts";
import { approveSessionHandler, approveSessionRoute } from "../../features/sessions/endpoints/approve-session";
import { createSessionHandler, createSessionRoute } from "../../features/sessions/endpoints/create-session";
import { followUpSessionHandler, followUpSessionRoute } from "../../features/sessions/endpoints/follow-up-session";
import {
  getQueuedMessagesHandler,
  getQueuedMessagesRoute,
} from "../../features/sessions/endpoints/get-queued-messages";
import {
  combineQueuedFollowUpsHandler,
  combineQueuedFollowUpsRoute,
  pendingQueuedFollowUpsHandler,
  pendingQueuedFollowUpsRoute,
} from "../../features/sessions/endpoints/pending-queued-follow-ups";
import {
  deleteQueuedFollowUpHandler,
  deleteQueuedFollowUpRoute,
  moveQueuedFollowUpHandler,
  moveQueuedFollowUpRoute,
  updateQueuedFollowUpHandler,
  updateQueuedFollowUpRoute,
} from "../../features/sessions/endpoints/queued-follow-ups";
import { resolveCreateWorkspace } from "../../features/sessions/endpoints/resolve-create-workspace";
import {
  updateSessionStatusHandler,
  updateSessionStatusRoute,
} from "../../features/sessions/endpoints/update-session-status";
import { getLiveWorkbenchContext, submittedWorkbenchOrigin } from "../../features/sessions/workbench-context";
import { createWorkspaceHandler, createWorkspaceRoute } from "../../features/workspaces/endpoints/create-workspace";
import {
  getWorkspaceDiffFileHandler,
  getWorkspaceDiffFileRoute,
  getWorkspaceDiffFilesHandler,
  getWorkspaceDiffFilesRoute,
  getWorkspaceDiffHandler,
  getWorkspaceDiffRoute,
} from "../../features/workspaces/endpoints/get-workspace-diff";
import {
  getWorkspaceDiffSummaryHandler,
  getWorkspaceDiffSummaryRoute,
} from "../../features/workspaces/endpoints/get-workspace-diff-summary";
import {
  getWorkspaceCapacityHandler,
  getWorkspaceCapacityRoute,
} from "../../features/workspaces/endpoints/workspace-capacity";
import {
  getWorkspaceFileHandler,
  getWorkspaceFileRoute,
  listWorkspaceFilesHandler,
  listWorkspaceFilesRoute,
} from "../../features/workspaces/endpoints/workspace-files";
import { readDeviceMedia } from "../../features/workspaces/endpoints/workspace-media";
import type { AppBindings } from "../../types";
import type { RelayDeps } from "./deps";
import { executeWithDeviceAttachments } from "./device-command-attachments";

const requestFor = (command: DeviceCommand) => {
  if (command.type === "workspace.capacity") return { path: "/workspaces/capacity", method: "GET" };
  if (command.type === "session.create") return { path: "/sessions", method: "POST", body: command.input };
  if (command.type === "workspace.create") return { path: "/workspaces", method: "POST", body: command.input };
  const id = encodeURIComponent(command.id);
  switch (command.type) {
    case "workspace.readMedia":
    case "workbench.context":
      throw new Error("These reads are dispatched directly.");
    case "session.queuedMessages":
      return { path: `/sessions/${id}/queued-messages`, method: "GET" };
    case "session.queuedFollowUps":
      return { path: `/sessions/${id}/queued-follow-ups`, method: "GET" };
    case "session.queueUpdate":
      return {
        path: `/sessions/${id}/queued-follow-ups/${command.queuePosition}`,
        method: "PATCH",
        body: command.input,
      };
    case "session.queueDelete":
      return {
        path: `/sessions/${id}/queued-follow-ups/${command.queuePosition}?${new URLSearchParams(command.expectedRevision ? { expectedRevision: command.expectedRevision } : {})}`,
        method: "DELETE",
      };
    case "session.queueMove":
      return {
        path: `/sessions/${id}/queued-follow-ups/${command.queuePosition}/move`,
        method: "POST",
        body: command.input,
      };
    case "session.queueCombine":
      return {
        path: `/sessions/${id}/queued-follow-ups/${command.queuePosition}/combine`,
        method: "POST",
        body: command.input,
      };
    case "session.interrupt":
      return { path: `/sessions/${id}/status`, method: "PATCH", body: { status: "cancelled" } };
    case "session.followUp":
      return { path: `/sessions/${id}/follow-up`, method: "POST", body: command.input };
    case "session.approve":
      return { path: `/sessions/${id}/approve`, method: "POST", body: command.input };
    case "workspace.readFile":
      return { path: `/workspaces/${id}/file?${new URLSearchParams({ path: command.path })}`, method: "GET" };
    case "workspace.diff":
      return { path: `/workspaces/${id}/diff?mode=${command.mode ?? "current"}`, method: "GET" };
    case "workspace.diffFiles":
      return { path: `/workspaces/${id}/diff-files?mode=${command.mode ?? "current"}`, method: "GET" };
    case "workspace.diffSummary":
      return { path: `/workspaces/${id}/diff-summary?mode=${command.mode ?? "current"}`, method: "GET" };
    case "workspace.diffFile":
      return {
        path: `/workspaces/${id}/diff-file?${new URLSearchParams({ mode: command.mode ?? "current", path: command.path })}`,
        method: "GET",
      };
    case "workspace.listFiles": {
      const query = new URLSearchParams();
      if (command.path !== undefined) query.set("path", command.path);
      if (command.query !== undefined) query.set("query", command.query);
      if (command.limit !== undefined) query.set("limit", String(command.limit));
      return { path: `/workspaces/${id}/files?${query}`, method: "GET" };
    }
  }
};

// Project command executors on this device share one outgoing media budget.
const mediaBudgets = new WeakMap<RelayDeps["workspaceService"], ReturnType<typeof createDeviceResultPacer>>();

/** Reuse the local actions and their validation. The relay cannot select an arbitrary host route. */
export const createDeviceCommandExecutor = (deps: RelayDeps, projectId: string) => {
  const routes = new OpenAPIHono<AppBindings>();
  routes.openapi(getQueuedMessagesRoute, getQueuedMessagesHandler(deps));
  routes.openapi(pendingQueuedFollowUpsRoute, pendingQueuedFollowUpsHandler(deps));
  routes.openapi(updateQueuedFollowUpRoute, updateQueuedFollowUpHandler(deps));
  routes.openapi(deleteQueuedFollowUpRoute, deleteQueuedFollowUpHandler(deps));
  routes.openapi(moveQueuedFollowUpRoute, moveQueuedFollowUpHandler(deps));
  routes.openapi(combineQueuedFollowUpsRoute, combineQueuedFollowUpsHandler(deps));
  const origins = new WeakMap<Request, WorkbenchOrigin>();
  const starters = new WeakMap<Request, SessionStarter>();
  routes.openapi(
    createSessionRoute,
    createSessionHandler(
      deps,
      (request) => origins.get(request),
      (request) => starters.get(request),
    ),
  );
  routes.openapi(
    followUpSessionRoute,
    followUpSessionHandler(deps, (request) => origins.get(request)),
  );
  routes.openapi(approveSessionRoute, approveSessionHandler(deps));
  routes.openapi(updateSessionStatusRoute, updateSessionStatusHandler(deps));
  routes.openapi(createWorkspaceRoute, createWorkspaceHandler(deps));
  routes.openapi(getWorkspaceCapacityRoute, getWorkspaceCapacityHandler(deps));
  routes.openapi(listWorkspaceFilesRoute, listWorkspaceFilesHandler(deps));
  routes.openapi(getWorkspaceFileRoute, getWorkspaceFileHandler(deps));
  routes.openapi(getWorkspaceDiffRoute, getWorkspaceDiffHandler(deps));
  routes.openapi(getWorkspaceDiffFilesRoute, getWorkspaceDiffFilesHandler(deps));
  routes.openapi(getWorkspaceDiffFileRoute, getWorkspaceDiffFileHandler(deps));
  routes.openapi(getWorkspaceDiffSummaryRoute, getWorkspaceDiffSummaryHandler(deps));
  const localSession = async (id: string) => (await deps.sessionService.get(id))?.project_id === projectId;
  const localWorkspace = async (id: string) => (await deps.workspaceService.get(id))?.project_id === projectId;
  const inScope = async (command: DeviceCommand) => {
    if (command.type === "workspace.capacity") return Boolean(await deps.projectService.get(projectId));
    if (command.type === "session.create") {
      const input = command.input;
      return (
        input.projectId === projectId &&
        (!input.workspaceId || Boolean((await resolveCreateWorkspace(deps, projectId, input.workspaceId)).workspace)) &&
        (!input.originalSessionId || (await localSession(input.originalSessionId)))
      );
    }
    if (command.type === "workspace.create") return command.input.projectId === projectId;
    if (command.type.startsWith("workspace.")) return localWorkspace(command.id);
    if (!(await localSession(command.id))) return false;
    return (
      command.type !== "session.followUp" ||
      !command.input.summaryFromSessionId ||
      (await localSession(command.input.summaryFromSessionId))
    );
  };
  return async (value: Json, context: { signal: AbortSignal }) => {
    context.signal.throwIfAborted();
    const command = deviceCommandSchema.parse(value);
    if (command.type === "workbench.context") {
      const view = getLiveWorkbenchContext(deps, projectId, command.id);
      return view
        ? { status: 200, body: jsonSchema.parse(view) }
        : { status: 404, body: { error: "Workbench unavailable" } };
    }
    if (!(await inScope(command)))
      return { status: 404, body: { error: "Resource not found on this device in this project" } };
    context.signal.throwIfAborted();
    if (command.type === "workspace.readMedia") {
      const pace = mediaBudgets.get(deps.workspaceService) ?? createDeviceResultPacer();
      mediaBudgets.set(deps.workspaceService, pace);
      const result = await readDeviceMedia(deps, command);
      await pace(Buffer.byteLength(JSON.stringify(result)), context.signal);
      return jsonSchema.parse(result);
    }
    return jsonSchema.parse(
      await executeWithDeviceAttachments(deps, projectId, command, async () => {
        context.signal.throwIfAborted();
        const request = requestFor(command);
        const relayRequest = new Request(new URL(request.path, "http://localhost"), {
          method: request.method,
          signal: context.signal,
          headers: { "content-type": "application/json" },
          ...("body" in request ? { body: JSON.stringify(request.body) } : {}),
        });
        if ("workbenchOrigin" in command && command.workbenchOrigin?.deviceId) {
          const origin = submittedWorkbenchOrigin(command.workbenchOrigin, projectId);
          if (origin) origins.set(relayRequest, origin);
        }
        if (command.type === "session.create" && command.startedBy) starters.set(relayRequest, command.startedBy);
        const response = await routes.request(relayRequest);
        return { status: response.status, body: jsonSchema.parse(await response.json()) };
      }),
    );
  };
};
