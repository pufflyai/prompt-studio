import { createRoute, z } from "@hono/zod-openapi";
import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import { CreationIdConflict } from "../../../services/creation-id";
import type { AppRouteHandler } from "../../../types";
import { deviceCommandResponse, remoteCreationDevice } from "../../account/device-command-response";
import { ProjectFolderMissingError } from "../../projects/project-folder-missing";
import type { WorkspacesRouteDeps } from "../deps";
import { createWorkspaceBodySchema, workspaceResponseSchema } from "../dto";
import { toExtensionWorkspace } from "../extension-workspace";
import { runWorkspaceProvisioning } from "../provision-coordinator";
import { InvalidWorkspaceParamsError } from "../workspace-provider-params";
import { createProviderBackedWorkspace, WorkspaceSourceNotFoundError } from "../workspace-provider-service";
import { InvalidWorkspaceShorthandError } from "../workspace-shorthand";

export const createWorkspaceRoute = createRoute({
  method: "post",
  path: "/workspaces",
  description: "Create a workspace through its provider, with optional resource anchors and shorthand prefix.",
  tags: ["Workspaces"],
  request: {
    query: z.object({}).strict(),
    body: {
      content: { "application/json": { schema: createWorkspaceBodySchema } },
    },
  },
  responses: {
    400: {
      description: "Invalid workspace shorthand or provider params.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    201: {
      description: "Workspace created.",
      content: { "application/json": { schema: workspaceResponseSchema } },
    },
    202: {
      description: "Workspace provisioning accepted.",
      content: { "application/json": { schema: workspaceResponseSchema } },
    },
    404: {
      description: "The workspace provider's required source is unavailable.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    409: {
      description: "The project has no folder on this device yet.",
      content: { "application/json": { schema: z.object({ error: z.string(), code: z.string().optional() }) } },
    },
  },
});

export const createWorkspaceHandler = (deps: WorkspacesRouteDeps): AppRouteHandler<typeof createWorkspaceRoute> => {
  return async (c) => {
    const input = c.req.valid("json");
    const device = await remoteCreationDevice(deps.accountService, input.device_id);
    if (device)
      return deviceCommandResponse(
        createWorkspaceRoute,
        deps.accountService,
        input.project_id,
        device.id,
        {
          type: "workspace.create",
          input: {
            id: input.id,
            projectId: input.project_id,
            providerId: input.provider_id,
            shorthandBase: input.shorthand_base,
            params: input.params,
            anchors: input.anchors,
          },
        },
        c.req.raw.signal,
        device.identity,
      );
    let workspace: Awaited<ReturnType<typeof createProviderBackedWorkspace>>;
    try {
      workspace = await createProviderBackedWorkspace(deps, {
        id: input.id,
        projectId: input.project_id,
        providerId: input.provider_id,
        params: input.params as JsonObject | undefined,
        anchors: input.anchors,
        shorthandBase: input.shorthand_base,
        standalone: !input.shorthand_base,
        provision: (workspace, repoPath) =>
          runWorkspaceProvisioning(deps, { projectId: input.project_id, workspace, repoPath }),
      });
    } catch (error) {
      if (error instanceof CreationIdConflict) return c.json({ error: error.message, code: error.code }, 409);
      if (error instanceof InvalidWorkspaceShorthandError || error instanceof InvalidWorkspaceParamsError)
        return c.json({ error: error.message }, 400);
      if (error instanceof WorkspaceSourceNotFoundError) return c.json({ error: error.message }, 404);
      if (error instanceof ProjectFolderMissingError) return c.json({ error: error.message, code: error.code }, 409);
      throw error;
    }

    const status = workspace.provider_state === "ready" && workspace.execution_kind === "local" ? 201 : 202;
    return c.json({ ...workspace, ...toExtensionWorkspace(workspace) }, status);
  };
};
