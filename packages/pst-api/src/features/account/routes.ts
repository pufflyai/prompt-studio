import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { accountSignInProviderSchema, deviceCommandSchema } from "pst-api-contracts";
import { teamMembershipReadSchema, teamMembershipWriteSchema } from "pst-sync-contracts";
import { managerOriginSchema } from "../../services/account/manager-client";
import {
  AccountRequestError,
  accountUnavailableMessage,
  type createNativeAccount,
} from "../../services/account/native-account";
import type { AppBindings } from "../../types";
import { registerBillingRoutes } from "./billing-routes";
import { registerCloudDeploymentRoutes } from "./cloud-deployment-routes";
import { enforceDeviceCommandBodyLimit } from "./device-command-body";
import { registerCloudProjectRoutes } from "./project-cloud-routes";
import { registerProjectPrivacyRoutes } from "./project-privacy-routes";
import {
  expectedAccountIdentity,
  expectedAccountQuery,
  expectedProjectAccountQuery,
  readExpectedAccount,
} from "./read-identity";

const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const responses = {
  200: { description: "Account result. The device credential stays in the native host.", ...json(z.unknown()) },
  400: { description: "Account request unavailable.", ...json(z.object({ error: z.string() })) },
};
const params = z.object({ id: z.string().min(1) });
const tags = ["Account"];

export const createAccountRoutes = (service: ReturnType<typeof createNativeAccount>) => {
  const routes = new OpenAPIHono<AppBindings>();
  routes.use("/account/projects/:id/devices/:deviceId/commands", enforceDeviceCommandBodyLimit);
  // Account service errors never reach generic API error logging or extension event payloads.
  routes.onError((error, c) =>
    c.json({ error: error instanceof AccountRequestError ? error.message : accountUnavailableMessage }, 400),
  );
  registerProjectPrivacyRoutes(routes, service);
  routes.openapi(createRoute({ method: "post", path: "/account/publisher-identity", tags, responses }), async (c) => {
    c.header("cache-control", "no-store");
    return c.json(await service.publisherIdentity(c.req.raw.signal), 200);
  });
  registerDeviceCommands(routes, service);
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/login",
      tags,
      request: {
        body: json(
          z.object({ managerOrigin: managerOriginSchema.optional(), provider: accountSignInProviderSchema.optional() }),
        ),
      },
      responses,
    }),
    async (c) => {
      const { managerOrigin, provider } = c.req.valid("json");
      return c.json(await service.login(managerOrigin, provider), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/projects/{id}/sync/sources/{sourceId}/retry",
      tags,
      request: { params: params.extend({ sourceId: z.string().min(1) }) },
      responses,
    }),
    async (c) => {
      const { id, sourceId } = c.req.valid("param");
      return c.json(await service.retryProjectSync(id, sourceId), 200);
    },
  );
  routes.openapi(
    createRoute({ method: "get", path: "/account/login/{id}", tags, request: { params }, responses }),
    (c) => c.json(service.loginStatus(c.req.valid("param").id), 200),
  );
  routes.openapi(
    createRoute({ method: "delete", path: "/account/login/{id}", tags, request: { params }, responses }),
    async (c) => c.json(await service.cancelLogin(c.req.valid("param").id), 200),
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/projects/{id}/sync",
      tags,
      request: { params, query: expectedProjectAccountQuery },
      responses,
    }),
    async (c) => {
      const query = c.req.valid("query");
      return c.json(
        await service.projectSyncStatus(
          c.req.valid("param").id,
          c.req.raw.signal,
          query.local === "true" ? null : readExpectedAccount(query),
        ),
        200,
      );
    },
  );
  routes.openapi(
    createRoute({ method: "post", path: "/account/projects/{id}/retry", tags, request: { params }, responses }),
    async (c) => c.json(await service.retryProjectSync(c.req.valid("param").id), 200),
  );
  routes.openapi(createRoute({ method: "get", path: "/account/teams", tags, responses }), async (c) =>
    c.json(await service.listTeams(c.req.raw.signal), 200),
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/teams",
      tags,
      request: {
        body: {
          required: true,
          ...json(
            z.object({
              name: z.string().trim().min(1).max(100),
              expected: expectedAccountIdentity.optional(),
              options: z.strictObject({ membersOpenAllProjects: z.boolean().optional() }).optional(),
            }),
          ),
        },
      },
      responses,
    }),
    async (c) => {
      const { name, expected, options } = c.req.valid("json");
      return c.json(await service.createTeam(name, expected, options), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/team-membership/read",
      tags,
      request: {
        body: {
          required: true,
          ...json(z.strictObject({ request: teamMembershipReadSchema, expected: expectedAccountIdentity.optional() })),
        },
      },
      responses,
    }),
    async (c) => {
      const { request, expected } = c.req.valid("json");
      return c.json(await service.readTeamMembership(request, expected, c.req.raw.signal), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/team-membership/write",
      tags,
      request: {
        body: {
          required: true,
          ...json(z.strictObject({ request: teamMembershipWriteSchema, expected: expectedAccountIdentity.optional() })),
        },
      },
      responses,
    }),
    async (c) => {
      const { request, expected } = c.req.valid("json");
      return c.json(await service.writeTeamMembership(request, expected), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account",
      description: "Read login, Cloud projects and account feature grants.",
      tags,
      responses,
    }),
    async (c) => c.json(await service.status(), 200),
  );
  registerCloudDeploymentRoutes(routes, service.deployment);
  registerBillingRoutes(routes, service.billing);
  routes.openapi(createRoute({ method: "post", path: "/account/logout", tags, responses }), async (c) =>
    c.json(await service.logout(), 200),
  );
  routes.openapi(
    createRoute({ method: "get", path: "/account/devices", tags, request: { query: expectedAccountQuery }, responses }),
    async (c) => {
      const query = c.req.valid("query");
      const expected = readExpectedAccount(query);
      return c.json(await service.devices(c.req.raw.signal, expected), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/devices/{id}/rename",
      tags,
      request: { params, body: json(z.object({ name: z.string() })) },
      responses,
    }),
    async (c) => c.json(await service.renameDevice(c.req.valid("param").id, c.req.valid("json").name), 200),
  );
  routes.openapi(
    createRoute({ method: "post", path: "/account/devices/{id}/remove", tags, request: { params }, responses }),
    async (c) => c.json(await service.removeDevice(c.req.valid("param").id), 200),
  );
  routes.openapi(
    createRoute({ method: "put", path: "/account/projects/{id}", tags, request: { params }, responses }),
    async (c) => c.json(await service.syncProject(c.req.valid("param").id), 200),
  );
  routes.openapi(
    createRoute({
      method: "put",
      path: "/account/projects/{id}/place",
      description: "Put a project in a team the signed-in person owns, or on their own devices.",
      tags,
      request: { params, body: json(z.strictObject({ teamAccountId: z.string().min(1).optional() })) },
      responses,
    }),
    async (c) => c.json(await service.moveProject(c.req.valid("param").id, c.req.valid("json").teamAccountId), 200),
  );
  routes.openapi(
    createRoute({ method: "delete", path: "/account/projects/{id}", tags, request: { params }, responses }),
    async (c) => c.json(await service.stopProjectSync(c.req.valid("param").id), 200),
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/projects/{id}/returned-changes",
      description: "Apply or discard changes held for review on this device, or clear its replaced-changes list.",
      tags,
      request: { params, body: json(z.object({ action: z.enum(["apply", "discard", "dismiss"]) })) },
      responses,
    }),
    async (c) => c.json(await service.resolveReturnedChanges(c.req.valid("param").id, c.req.valid("json").action), 200),
  );
  registerCloudProjectRoutes(routes, service);
  return routes;
};

const registerDeviceCommands = (routes: OpenAPIHono<AppBindings>, service: ReturnType<typeof createNativeAccount>) => {
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/projects/{id}/devices/{deviceId}/commands",
      tags,
      request: {
        params: params.extend({ deviceId: z.string().min(1) }),
        body: { required: true, ...json(deviceCommandSchema) },
      },
      responses: {
        ...responses,
        413: { description: "The encoded remote command exceeds 64 MiB.", ...json(z.object({ error: z.string() })) },
      },
    }),
    async (c) => {
      const { id, deviceId } = c.req.valid("param");
      const command = c.req.valid("json");
      if (
        command.type === "session.approve" &&
        command.input.decision === "approve" &&
        (!c.get("invocationHuman") || c.req.header("x-pstdio-invocation-token") !== undefined)
      )
        return c.json({ error: "Verified owner approval required." }, 400);
      const result: unknown = await service.sendDeviceCommand(id, deviceId, command, c.req.raw.signal);
      return c.json(result, 200);
    },
  );
};
