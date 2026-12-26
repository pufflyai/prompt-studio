import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { accountSignInProviderSchema } from "pst-api-contracts";
import type { createCloudDeploymentSettings } from "../../services/account/cloud-deployment-settings";
import type { AppBindings } from "../../types";

const tags = ["Account"];
const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const responses = {
  200: {
    description: "Selected and active Cloud account service.",
    ...json(
      z.object({
        deploymentOrigin: z.string().nullable(),
        managerOrigin: z.string(),
        activeManagerOrigin: z.string().nullable(),
        signInProviders: z.array(accountSignInProviderSchema).optional(),
      }),
    ),
  },
  400: { description: "The deployment could not be selected.", ...json(z.object({ error: z.string() })) },
};

export function registerCloudDeploymentRoutes(
  routes: OpenAPIHono<AppBindings>,
  service: ReturnType<typeof createCloudDeploymentSettings>,
) {
  routes.openapi(createRoute({ method: "get", path: "/account/deployment", tags, responses }), async (c) => {
    c.header("cache-control", "no-store");
    return c.json(await service.status(), 200);
  });
  routes.openapi(
    createRoute({
      method: "put",
      path: "/account/deployment",
      tags,
      request: {
        body: {
          required: true,
          ...json(z.strictObject({ deploymentOrigin: z.string().nullable(), confirmed: z.boolean().optional() })),
        },
      },
      responses,
    }),
    async (c) => c.json(await service.select(c.req.valid("json"), c.req.raw.signal), 200),
  );
}
