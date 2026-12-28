import type { createAppDatabaseServices } from "../../app-database";
import { createSettingsRoutes } from "../../features/settings/routes";
import { EventBus } from "../../features/sync/event-bus";
import { createProjectService } from "../../services/project-service";
import { createSettingsService } from "../../services/settings-service";
import { projectRoutes } from "../project-reads";

type Core = Pick<
  ReturnType<typeof createAppDatabaseServices>,
  "projectsDBService" | "settingsDBService" | "environmentDBService" | "preferencesDBService"
>;

export function coreServices(dbs: Core) {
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
  const start = async () => {
    const identity = await dbs.environmentDBService.get();
    await dbs.settingsDBService.get();
    return identity;
  };
  return { start, projects, api, work: projects.work, eventBus };
}
