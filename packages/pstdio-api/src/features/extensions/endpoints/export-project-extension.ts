import { createRoute, z } from "@hono/zod-openapi";
import { exportExtension } from "pstdio-extensions/distribution";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";

export const exportProjectExtensionRoute = createRoute({
  method: "get",
  path: "/projects/{projectId}/extensions/{instanceId}/export",
  description: "Download an extension's shareable files as a ZIP archive.",
  tags: ["Extensions"],
  request: { params: z.object({ projectId: z.string(), instanceId: z.string() }).strict() },
  responses: {
    200: {
      description: "Extension ZIP",
      content: { "application/zip": { schema: z.string().openapi({ format: "binary" }) } },
    },
    400: {
      description: "Extension cannot be exported",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    404: {
      description: "Extension not found",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
  },
});

export const exportProjectExtensionHandler =
  (deps: Pick<ExtensionsRouteDeps, "extensionService">): AppRouteHandler<typeof exportProjectExtensionRoute> =>
  async (c) => {
    const { projectId, instanceId } = c.req.valid("param");
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return c.json({ error: `Extension instance not found: ${instanceId}` }, 404);
    try {
      const exported = await exportExtension(existing.installedSource.source_path);
      return c.body(exported.bytes, 200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "Cache-Control": "no-store",
      });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not export extension." }, 400);
    }
  };
