import { createRoute, z } from "@hono/zod-openapi";
import { primeAcceptedExtensionBackend, readAcceptedRevision } from "pstdio-extensions";
import { apiLogger } from "../../../lib/logger";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps, ExtensionWebviewMetadataDeps } from "../deps";
import { navigationWebviewOwners } from "../navigation-webview-workers";
import { assembleWorkbenchMetadata } from "../workbench-metadata-assembly";

export const prewarmWebviewWorkersRoute = createRoute({
  method: "post",
  path: "/projects/{projectId}/extensions/prewarm",
  tags: ["Extensions"],
  description: "Prewarm accepted backend workers for navigation-reachable webviews without executing commands.",
  request: { params: z.object({ projectId: z.string() }) },
  responses: {
    200: {
      description: "Workers prepared",
      content: {
        "application/json": {
          schema: z.object({ workers: z.number(), rssDelta: z.number(), workerRssBytes: z.number() }),
        },
      },
    },
  },
});
export const prewarmWebviewWorkersHandler =
  (deps: ExtensionsRouteDeps & ExtensionWebviewMetadataDeps): AppRouteHandler<typeof prewarmWebviewWorkersRoute> =>
  async (c) => {
    const { projectId } = c.req.valid("param");
    const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
    const metadata = await assembleWorkbenchMetadata(deps, projectId, snapshot.runtime, snapshot.enabledSources);
    const owners = navigationWebviewOwners(metadata);
    const before = process.memoryUsage().rss;
    let workers = 0;
    let workerRssBytes = 0;
    // Serial speculative starts leave capacity for the user's next click.
    for (const { installedSource } of snapshot.enabledSources) {
      if (c.req.raw.signal.aborted) break;
      if (!owners.has(installedSource.extension_id)) continue;
      const revision = await readAcceptedRevision(installedSource.source_path);
      if (!revision) continue;
      const warmed = await primeAcceptedExtensionBackend(installedSource.source_path, revision);
      workerRssBytes += warmed?.rssBytes ?? 0;
      workers++;
    }
    const cost = { workers, workerRssBytes, rssDelta: process.memoryUsage().rss - before };
    apiLogger.info({ event: "extension.webview.prewarm", projectId, ...cost }, "Prewarmed navigation webview workers");
    return c.json(cost, 200);
  };
