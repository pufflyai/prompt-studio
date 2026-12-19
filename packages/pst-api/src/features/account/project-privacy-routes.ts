import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import type { createNativeAccount } from "../../services/account/native-account";
import type { AppBindings } from "../../types";

export const registerProjectPrivacyRoutes = (
  routes: OpenAPIHono<AppBindings>,
  service: ReturnType<typeof createNativeAccount>,
) => {
  const params = z.object({ id: z.string().min(1) });
  const responses = {
    200: { description: "Device owner private-data result.", content: { "application/json": { schema: z.unknown() } } },
    400: {
      description: "Private data unavailable.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
  };
  for (const operation of ["status", "export", "delete"] as const) {
    routes.openapi(
      createRoute({
        method: operation === "status" ? "get" : "post",
        path: `/account/projects/{id}/private-data/${operation}`,
        tags: ["Account"],
        request: { params },
        responses,
      }),
      async (c) => {
        // Delegated requests never fall back to a browser owner's stronger identity.
        const owner = Boolean(c.get("invocationHuman")) && c.req.header("x-pstdio-invocation-token") === undefined;
        c.header("Cache-Control", "no-store");
        const result = await service.privateData[operation](c.req.valid("param").id, owner);
        return c.json(result ?? { ok: true }, 200);
      },
    );
  }
};
