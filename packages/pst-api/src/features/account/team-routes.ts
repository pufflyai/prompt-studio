import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { teamMembershipReadSchema, teamMembershipWriteSchema } from "pst-sync-contracts";
import type { createNativeAccount } from "../../services/account/native-account";
import type { AppBindings } from "../../types";
import { expectedAccountIdentity } from "./read-identity";

const tags = ["Account"];
const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const responses = {
  200: { description: "Account result. The device credential stays in the native host.", ...json(z.unknown()) },
  400: { description: "Account request unavailable.", ...json(z.object({ error: z.string() })) },
};

export const registerTeamRoutes = (
  routes: OpenAPIHono<AppBindings>,
  service: Pick<
    ReturnType<typeof createNativeAccount>,
    "listTeams" | "createTeam" | "readTeamMembership" | "writeTeamMembership"
  >,
) => {
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/teams",
      tags,
      request: { query: z.object({ refresh: z.literal("true").optional() }) },
      responses,
    }),
    async (c) => c.json(await service.listTeams(c.req.raw.signal, c.req.valid("query").refresh === "true"), 200),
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
};
