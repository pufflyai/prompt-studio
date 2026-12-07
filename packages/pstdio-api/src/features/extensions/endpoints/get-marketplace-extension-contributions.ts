import { existsSync } from "node:fs";
import { join } from "node:path";
import { createRoute, z } from "@hono/zod-openapi";
import { marketplaceExtensionMetadataSchema } from "pstdio-api-contracts";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createRegistryClient } from "pstdio-extensions/distribution";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps, ExtensionWebviewMetadataDeps } from "../deps";
import { selectExtensionCatalogEntry } from "../extension-catalog";
import { assembleAvailableExtensionMetadata } from "../workbench-metadata-assembly";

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
  deps: ExtensionsRouteDeps & ExtensionWebviewMetadataDeps,
): AppRouteHandler<typeof getMarketplaceExtensionContributionsRoute> => {
  return async (c) => {
    const { installName, projectId } = c.req.valid("param");
    const project = await deps.projectService.get(projectId);
    if (!project) return c.json({ error: `Project not found: ${projectId}` }, 404);

    const marketplace = deps.extensionUpgradeService;
    if (!marketplace) return c.json({ error: "This Prompt Studio host does not provide available extensions." }, 409);

    const installed = await deps.extensionService.getInstalledSource(installName);
    if (installed && existsSync(join(installed.source_path, "package.json"))) {
      const runtime = await deps.extensionRuntimeCatalog.getSourcesRuntime([installed]);
      return c.json(
        assembleAvailableExtensionMetadata(deps, runtime, {
          extensionId: installed.extension_id,
          installName,
          installedExtensionId: installed.id,
        }),
        200,
      );
    }

    const unavailable = () => c.json({ error: "Contribution preview is unavailable for this release." }, 409);
    const entry = selectExtensionCatalogEntry(await marketplace.getCatalog(), installName);
    if (!marketplace.registry || entry?.origin.ref !== "{hostRelease}" || !entry.extensionId) return unavailable();

    try {
      const registry = createRegistryClient(marketplace.registry);
      const release = await registry.latest(entry.extensionId, EXTENSION_API_VERSION, c.req.raw.signal);
      const preview = await registry.preview(release, c.req.raw.signal);
      if (!preview) return unavailable();
      return c.json(
        {
          preview,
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
