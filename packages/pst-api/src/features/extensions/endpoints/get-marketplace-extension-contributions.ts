import { createRoute, z } from "@hono/zod-openapi";
import { marketplaceExtensionMetadataSchema } from "pst-api-contracts";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { createRegistryClient } from "pst-extensions/distribution";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";
import { selectExtensionCatalogEntry } from "../extension-catalog";

const errorSchema = z.object({ error: z.string() });

export const getMarketplaceExtensionContributionsRoute = createRoute({
  method: "get",
  path: "/projects/{projectId}/extensions/marketplace/{installName}/contributions",
  description: "Contributions declared by an available Prompt Studio extension.",
  tags: ["Extensions"],
  request: {
    params: z
      .object({
        installName: z.string().openapi({ description: "Available extension name" }),
        projectId: z.string().openapi({ description: "Project ID" }),
      })
      .strict(),
  },
  responses: {
    200: {
      description: "The available extension's declared contributions.",
      content: { "application/json": { schema: marketplaceExtensionMetadataSchema } },
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: errorSchema } },
    },
    409: {
      description: "Available extension metadata cannot be prepared by this host.",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const getMarketplaceExtensionContributionsHandler = (
  deps: ExtensionsRouteDeps,
): AppRouteHandler<typeof getMarketplaceExtensionContributionsRoute> => {
  return async (c) => {
    const { installName, projectId } = c.req.valid("param");
    const project = await deps.projectService.get(projectId);
    if (!project) return c.json({ error: `Project not found: ${projectId}` }, 404);

    const marketplace = deps.extensionUpgradeService;
    if (!marketplace) return c.json({ error: "This Prompt Studio host does not provide available extensions." }, 409);

    const unavailable = () => c.json({ error: "Contribution preview is unavailable for this release." }, 409);
    try {
      const entry = selectExtensionCatalogEntry(await marketplace.getCatalog(), installName);
      if (!entry) return unavailable();
      const registry = createRegistryClient(entry.origin.url);
      const release = await registry.latest(entry.extensionId, EXTENSION_API_VERSION, c.req.raw.signal);
      const preview = await registry.preview(release, c.req.raw.signal);
      if (!preview) return unavailable();
      return c.json(
        {
          preview,
          ...(release.publishedAt && { publishedAt: release.publishedAt }),
          extensions: [
            {
              id: entry.extensionId,
              name: entry.installName,
              displayName: entry.displayName,
              description: entry.description,
              version: release.version,
              sourcePath: "",
            },
          ],
          commands: [],
          menuContributions: [],
          modes: [],
          pages: [],
          views: [],
          viewMenus: [],
          placements: [],
          resourceKinds: [],
          navigationItems: [],
          navigationTrees: [],
          statusBarItems: [],
          settingsPanels: [],
          diagnostics: [],
        },
        200,
      );
    } catch {
      return unavailable();
    }
  };
};
