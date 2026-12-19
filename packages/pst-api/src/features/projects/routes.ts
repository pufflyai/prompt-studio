import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppBindings } from "../../types";
import type { ProjectsRouteDeps } from "./deps";
import { attachWorkspaceHandler, attachWorkspaceRoute } from "./endpoints/attach-workspace";
import { createProjectHandler, createProjectRoute } from "./endpoints/create-project";
import { bindEnvironmentHandler, bindEnvironmentRoute } from "./endpoints/environment-binding";
import {
  chooseProjectFolderHandler,
  chooseProjectFolderRoute,
  getProjectFolderHandler,
  getProjectFolderRoute,
} from "./endpoints/folder";
import { getProjectHandler, getProjectRoute } from "./endpoints/get-project";
import {
  getHarnessParamDefaultsHandler,
  getHarnessParamDefaultsRoute,
  putHarnessParamDefaultsHandler,
  putHarnessParamDefaultsRoute,
} from "./endpoints/harness-param-defaults";
import { listProjectsHandler, listProjectsRoute } from "./endpoints/list-projects";
import { openProjectHandler, openProjectRoute } from "./endpoints/open-project";
import {
  getProjectCompositionHandler,
  getProjectCompositionRoute,
  putProjectCompositionHandler,
  putProjectCompositionRoute,
} from "./endpoints/project-composition";
import { queryProjectsHandler, queryProjectsRoute } from "./endpoints/query-projects";
import {
  listRecoveryPointsHandler,
  listRecoveryPointsRoute,
  restoreProjectHandler,
  restoreProjectRoute,
} from "./endpoints/recovery";
import { removeProjectHandler, removeProjectRoute } from "./endpoints/remove-project";
import { resolveResourceOpeningsHandler, resolveResourceOpeningsRoute } from "./endpoints/resource-openings";
import { retryProjectSetupHandler, retryProjectSetupRoute } from "./endpoints/retry-project-setup";
import { updateProjectHandler, updateProjectRoute } from "./endpoints/update-project";

export const createProjectRoutes = (deps: ProjectsRouteDeps) => {
  const routes = new OpenAPIHono<AppBindings>();
  routes.openapi(resolveResourceOpeningsRoute, resolveResourceOpeningsHandler(deps));
  routes.openapi(getProjectCompositionRoute, getProjectCompositionHandler(deps));
  routes.openapi(putProjectCompositionRoute, putProjectCompositionHandler(deps));
  routes.openapi(listRecoveryPointsRoute, listRecoveryPointsHandler(deps));
  routes.openapi(restoreProjectRoute, restoreProjectHandler(deps));

  routes.openapi(queryProjectsRoute, queryProjectsHandler(deps));
  routes.openapi(listProjectsRoute, listProjectsHandler(deps));
  routes.openapi(bindEnvironmentRoute, bindEnvironmentHandler(deps));
  routes.openapi(attachWorkspaceRoute, attachWorkspaceHandler(deps));
  routes.openapi(getProjectFolderRoute, getProjectFolderHandler(deps));
  routes.openapi(chooseProjectFolderRoute, chooseProjectFolderHandler(deps));
  routes.openapi(openProjectRoute, openProjectHandler(deps));
  routes.openapi(createProjectRoute, createProjectHandler(deps));
  routes.openapi(retryProjectSetupRoute, retryProjectSetupHandler(deps));
  routes.openapi(getProjectRoute, getProjectHandler(deps));
  routes.openapi(getHarnessParamDefaultsRoute, getHarnessParamDefaultsHandler(deps));
  routes.openapi(putHarnessParamDefaultsRoute, putHarnessParamDefaultsHandler(deps));
  routes.openapi(updateProjectRoute, updateProjectHandler(deps));
  routes.openapi(removeProjectRoute, removeProjectHandler(deps));

  return routes;
};
