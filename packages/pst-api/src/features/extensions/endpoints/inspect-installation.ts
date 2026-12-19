import { createRoute, z } from "@hono/zod-openapi";
import {
  githubInspectionSchema,
  inspectGitHubSchema,
  inspectInstallTargetSchema,
  installTargetSchema,
} from "pstdio-api-contracts";
import type { AppRouteHandler } from "../../../types";
import { extensionInstallFailure } from "../extension-install-failure";
import { requireInstallAccess } from "../extension-install-target";
import { inspectGitHub } from "../github-source";
import type { ProjectExtensionLifecycleRouteDeps } from "../project-extension-lifecycle";

const failure = {
  description: "Cannot inspect this extension.",
  content: { "application/json": { schema: z.object({ error: z.string(), code: z.string().optional() }) } },
};
const failures = { 400: failure, 403: failure, 404: failure, 409: failure, 413: failure, 422: failure, 503: failure };
const params = z.object({ projectId: z.string() });
export const inspectGitHubRoute = createRoute({
  method: "post",
  path: "/projects/{projectId}/extensions/inspect-github",
  tags: ["Extensions"],
  request: { params, body: { required: true, content: { "application/json": { schema: inspectGitHubSchema } } } },
  responses: {
    200: {
      description: "GitHub packages at a resolved commit.",
      content: { "application/json": { schema: githubInspectionSchema } },
    },
    ...failures,
  },
});
export const inspectInstallTargetRoute = createRoute({
  method: "post",
  path: "/projects/{projectId}/extensions/install-target",
  tags: ["Extensions"],
  request: {
    params,
    body: { required: true, content: { "application/json": { schema: inspectInstallTargetSchema } } },
  },
  responses: {
    200: {
      description: "Installation destination and replacement impact.",
      content: { "application/json": { schema: installTargetSchema } },
    },
    ...failures,
  },
});

export const inspectGitHubHandler =
  (deps: ProjectExtensionLifecycleRouteDeps): AppRouteHandler<typeof inspectGitHubRoute> =>
  async (c) => {
    const { projectId } = c.req.valid("param");
    try {
      await requireInstallAccess(deps, projectId, c.req.raw.signal);
      return c.json(await inspectGitHub(c.req.valid("json"), c.req.raw.signal, deps.extensionApiMode), 200);
    } catch (error) {
      const result = await extensionInstallFailure(error);
      if (result) return c.json(result.body, result.status);
      throw error;
    }
  };
export const inspectInstallTargetHandler =
  (deps: ProjectExtensionLifecycleRouteDeps): AppRouteHandler<typeof inspectInstallTargetRoute> =>
  async (c) => {
    const { projectId } = c.req.valid("param");
    try {
      return c.json(await deps.projectExtensionLifecycle.inspectInstallTarget(projectId, c.req.valid("json")), 200);
    } catch (error) {
      const result = await extensionInstallFailure(error);
      if (result) return c.json(result.body, result.status);
      throw error;
    }
  };
