import type { createAppDatabaseServices } from "../../app-database";
import { createSettingsApi } from "../../features/extensions/command-environment/settings";
import {
  getWebviewPreferenceHandler,
  getWebviewPreferenceRoute,
  setWebviewPreferenceHandler,
  setWebviewPreferenceRoute,
} from "../../features/extensions/endpoints/webview-preferences";
import { createExtensionSettingsService } from "../../features/extensions/extension-settings-service";
import { createSettingsRoutes } from "../../features/settings/routes";
import { EventBus } from "../../features/sync/event-bus";
import { createProjectService } from "../../services/project-service";
import { createSettingsService } from "../../services/settings-service";
import { projectRoutes } from "../project-reads";

type Core = Pick<
  ReturnType<typeof createAppDatabaseServices>,
  | "projectsDBService"
  | "settingsDBService"
  | "environmentDBService"
  | "preferencesDBService"
  | "webviewPreferencesDBService"
  | "extensionSettingsDBService"
  | "extensionSkillPreferencesDBService"
  | "extensionAutomationPreferencesDBService"
>;

export function coreServices(dbs: Core, projectId: string) {
  const eventBus = new EventBus();
  const projects = createProjectService({
    projectsDBService: dbs.projectsDBService,
    eventBus,
    // This schema has no other synced tables. The database refuses to
    // remove a project with an installed extension and external owners.
    syncService: {
      async cascadeDeletes(table, id) {
        if (table !== "projects") throw Error("Unsupported cascade");
        return [{ table, id }];
      },
    },
  });
  const settingsService = createSettingsService({ settingsDb: dbs.settingsDBService, eventBus });
  const api = projectRoutes(projects);
  api.route("/", createSettingsRoutes({ settingsService }));
  const extensionSettingsService = createExtensionSettingsService(dbs);
  const work = projects.work;
  const settingsFor = (input: Parameters<typeof createSettingsApi>[1]): ReturnType<typeof createSettingsApi> => {
    const settings = createSettingsApi({ extensionSettingsService }, input);
    const read = <T>(fn: () => Promise<T>) => {
      if (!work.canRead(projectId)) return Promise.reject(Error("Unavailable owner"));
      return fn();
    };
    return {
      all: () => read(() => settings.all()),
      get: (key) => read(() => settings.get(key)),
      set: (key, value) => work.run(projectId, () => read(() => settings.set(key, value))),
      delete: (key) => work.run(projectId, () => read(() => settings.delete(key))),
    };
  };
  const attachPreferences = (
    extensionService: Parameters<typeof getWebviewPreferenceHandler>[0]["extensionService"],
  ) => {
    api.use("/projects/:projectId/extensions/:instanceId/preferences/:name", async (c, next) => {
      if (c.req.param("projectId") !== projectId || !work.canRead(projectId))
        return c.json({ error: "Unknown project" }, 404);
      const { scope, scopeId } = c.req.query();
      if (
        scope === "session" ||
        scope === "workspace" ||
        (scope === "project" && scopeId !== undefined && scopeId !== projectId)
      )
        return c.json({ error: "Unsupported scope" }, 400);
      if (c.req.method === "GET") return next();
      if (work.blocked(projectId)) return c.json({ error: "Project frozen" }, 409);
      return work.run(projectId, next);
    });
    const deps = { extensionService, eventBus, webviewPreferencesDBService: dbs.webviewPreferencesDBService };
    api.openapi(getWebviewPreferenceRoute, getWebviewPreferenceHandler(deps));
    api.openapi(setWebviewPreferenceRoute, setWebviewPreferenceHandler(deps));
  };
  const start = async () => {
    const identity = await dbs.environmentDBService.get();
    await dbs.settingsDBService.get();
    return identity;
  };
  return {
    extensionSettingsService,
    start,
    projects,
    api,
    work: projects.work,
    eventBus,
    attachPreferences,
    settingsFor,
  };
}
