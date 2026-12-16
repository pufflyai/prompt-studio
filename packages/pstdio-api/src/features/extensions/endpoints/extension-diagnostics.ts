import { join } from "node:path";
import { createRoute, z } from "@hono/zod-openapi";
import { extensionDiagnosticsResponseSchema } from "pstdio-api-contracts";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";
import { checkExtensionRoots } from "../extension-runtime";
import { resolvePstdioHome } from "../install-extension-source";

export const extensionDiagnosticsRoute = createRoute({
  method: "get",
  path: "/projects/{projectId}/extensions/diagnostics",
  tags: ["Extensions"],
  request: {
    params: z.object({ projectId: z.string() }).strict(),
    query: z.object({ scope: z.enum(["user", "repo"]).optional() }).strict(),
  },
  responses: {
    200: {
      description: "Checks of this host's installed roots.",
      content: { "application/json": { schema: extensionDiagnosticsResponseSchema } },
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    409: {
      description: "Project has no local folder.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
  },
});
export const extensionDiagnosticsHandler =
  (deps: ExtensionsRouteDeps): AppRouteHandler<typeof extensionDiagnosticsRoute> =>
  async (c) => {
    const { projectId } = c.req.valid("param");
    const { scope } = c.req.valid("query");
    const workspace = await deps.workspaceService.getDefault(projectId);
    if (!workspace) return c.json({ error: "Project not found." }, 404);
    const projectFolder = workspace.execution_kind === "local" ? workspace.root_path : null;
    if (scope === "repo" && !projectFolder) return c.json({ error: "This project has no local folder." }, 409);
    // Scope selects which reports to return. A companion may target a board in the other root.
    const paths = [join(resolvePstdioHome({ env: process.env }), "extensions")];
    if (projectFolder) paths.push(join(projectFolder, ".pstdio", "extensions"));
    const checks = await checkExtensionRoots(paths);
    const roots = checks
      .map((check, index) => ({
        scope: index === 0 ? ("user" as const) : ("repo" as const),
        path: check.extensionsRoot,
        check,
      }))
      .filter((root) => !scope || scope === root.scope);
    return c.json({ roots }, 200);
  };
