import { OpenAPIHono } from "@hono/zod-openapi";
import { getProjectHandler, getProjectRoute } from "../features/projects/endpoints/get-project";
import { queryProjectsHandler, queryProjectsRoute } from "../features/projects/endpoints/query-projects";
import { createProjectReader, type createProjectService } from "../services/project-service";
import { createProjectWork } from "../services/project-work";
import type { AppBindings } from "../types";

// No listener or project mutations. Exercise the same handlers and request
// validation as the installed host without starting its PGlite worker.
export function projectReadApi(db: Parameters<typeof createProjectReader>[0]) {
  const work = createProjectWork();
  const projectService = { ...createProjectReader(db, work), isSettingUp: () => false };
  return { api: projectRoutes(projectService), work };
}

export function projectRoutes(
  projectService: Pick<ReturnType<typeof createProjectService>, "isSettingUp" | "get" | "query">,
) {
  const api = new OpenAPIHono<AppBindings>().basePath("/v1");
  api.openapi(queryProjectsRoute, queryProjectsHandler({ projectService }));
  api.openapi(getProjectRoute, getProjectHandler({ projectService }));
  return api;
}
