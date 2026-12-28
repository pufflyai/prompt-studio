import { createRoute, z } from "@hono/zod-openapi";
import { projectExtensionReleaseSchema } from "pst-api-contracts";
import { ExtensionRegistryError, ExtensionRegistryUnavailableError } from "pst-extensions/distribution";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";

const errorSchema = z.object({ error: z.string() });

export const getProjectExtensionReleaseRoute = createRoute({
  method: "get",
  path: "/projects/{projectId}/extensions/{instanceId}/release",
  description: "The registry release an installed extension runs, with its publication date.",
  tags: ["Extensions"],
  request: {
    params: z
      .object({
        projectId: z.string().openapi({ description: "Project ID" }),
        instanceId: z.string().openapi({ description: "Project extension instance ID" }),
      })
      .strict(),
  },
  responses: {
    200: {
      description:
        "The installed release. Folder and Git sources, and versions that differ from the recorded release, have no date.",
      content: { "application/json": { schema: projectExtensionReleaseSchema } },
    },
    404: {
      description: "Extension not found.",
      content: { "application/json": { schema: errorSchema } },
    },
    503: {
      description: "The extension registry is unreachable.",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const getProjectExtensionReleaseHandler =
  (
    deps: Pick<ExtensionsRouteDeps, "extensionService" | "extensionUpgradeService">,
  ): AppRouteHandler<typeof getProjectExtensionReleaseRoute> =>
  async (c) => {
    const { projectId, instanceId } = c.req.valid("param");
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return c.json({ error: `Extension instance not found: ${instanceId}` }, 404);
    const version = existing.installedSource.version ?? null;
    try {
      const release = await deps.extensionUpgradeService?.installedRelease(existing.installedSource, c.req.raw.signal);
      return c.json({ version, publishedAt: release?.publishedAt ?? null }, 200);
    } catch (error) {
      if (error instanceof ExtensionRegistryUnavailableError) return c.json({ error: error.message }, 503);
      // A registry that is not configured or no longer lists the release cannot date it.
      if (error instanceof ExtensionRegistryError) return c.json({ version, publishedAt: null }, 200);
      throw error;
    }
  };
