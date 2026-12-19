import { join } from "node:path";
import { createRoute, z } from "@hono/zod-openapi";
import { extensionDiagnosticsResponseSchema } from "pstdio-api-contracts";
import type { AppRouteHandler } from "../../../types";
import { addRootContributionDiagnostics } from "../contribution-diagnostics-view";
import type { ExtensionsRouteDeps } from "../deps";
import { checkExtensionRoots } from "../extension-runtime";
import { resolvePstdioHome } from "../install-extension-source";
import { installedSourceIssue } from "../live-source-health";
import { hasInstalledSource, sourceScope, toProjectExtensionInstance } from "../project-extension-instance";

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
  (
    deps: Pick<ExtensionsRouteDeps, "extensionApiMode" | "extensionRuntimeCatalog"> & {
      extensionService: Pick<ExtensionsRouteDeps["extensionService"], "listProjectExtensionInstances">;
      workspaceService: Pick<ExtensionsRouteDeps["workspaceService"], "getDefault">;
    },
  ): AppRouteHandler<typeof extensionDiagnosticsRoute> =>
  async (c) => {
    const { projectId } = c.req.valid("param");
    const { scope } = c.req.valid("query");
    const workspace = await deps.workspaceService.getDefault(projectId);
    if (!workspace) return c.json({ error: "Project not found." }, 404);
    const projectFolder = workspace.execution_kind === "local" ? workspace.root_path : null;
    if (scope === "repo" && !projectFolder) return c.json({ error: "This project has no local folder." }, 409);
    const paths = [];
    if (scope !== "repo") paths.push(join(resolvePstdioHome({ env: process.env }), "extensions"));
    if (scope !== "user" && projectFolder) paths.push(join(projectFolder, ".pstdio", "extensions"));
    // A scoped check cannot evaluate packages in the other root. Defer those references to a full check.
    const checks = await checkExtensionRoots(paths, {
      extensionApiMode: deps.extensionApiMode,
      projectFolder: projectFolder ?? undefined,
      isolatedSource: Boolean(scope && projectFolder),
    });
    const roots = checks.map((check, index) => ({
      scope: scope ?? (index === 0 ? ("user" as const) : ("repo" as const)),
      path: check.extensionsRoot,
      check: addRootContributionDiagnostics(deps.extensionRuntimeCatalog, projectId, check),
    }));
    const records = await deps.extensionService.listProjectExtensionInstances(projectId);
    const selected = records
      .filter(
        ({ installedSource }) =>
          !scope || sourceScope(installedSource.source_path) === (scope === "user" ? "global" : "repo"),
      )
      .filter(hasInstalledSource);
    const installed = (
      await Promise.all(
        selected.map(async ({ instance, installedSource }) => {
          const { extensionId, sourcePath, lastError } = toProjectExtensionInstance(
            instance,
            installedSource,
            undefined,
            { extensionApiMode: deps.extensionApiMode },
          );
          const failures = instanceErrors(lastError);
          const issue = instance.enabled ? await installedSourceIssue(sourcePath, deps.extensionApiMode) : undefined;
          if (issue) failures.push(issue);
          return failures.map((failure) => ({ extensionId, sourcePath, ...failure }));
        }),
      )
    ).flat();
    return c.json({ roots, installed }, 200);
  };

const instanceErrors = (error?: Record<string, unknown> | null) =>
  error
    ? [{ code: String(error.code ?? "extension_error"), message: String(error.message ?? "Extension failed to load") }]
    : [];
