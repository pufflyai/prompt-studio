import type { createProjectsDBService } from "pst-db";
import type { EventBus } from "../features/sync/event-bus";
import { createProjectWork } from "./project-work";
import type { createSyncService } from "./sync-service";

export type ProjectServiceDeps = {
  projectsDBService: ReturnType<typeof createProjectsDBService>;
  syncService: Pick<ReturnType<typeof createSyncService>, "cascadeDeletes">;
  eventBus: EventBus;
  work?: ReturnType<typeof createProjectWork>;
};

export const createProjectReader = (
  db: Pick<ProjectServiceDeps["projectsDBService"], "query"> & {
    get(id: string): Promise<Awaited<ReturnType<ProjectServiceDeps["projectsDBService"]["get"]>> | null>;
  },
  work: ReturnType<typeof createProjectWork>,
) => ({
  get: async (id: string) => (!work.canRead(id) ? null : db.get(id)),
  query: (input?: Parameters<typeof db.query>[0]) => db.query(input, work.hiddenIds()),
});

export const createProjectService = (deps: ProjectServiceDeps) => {
  const db = deps.projectsDBService;
  const work = deps.work ?? createProjectWork();
  const initializing = new Map<string, { published: boolean; readyToJoin: boolean; done: Promise<void> }>();
  const pendingSetups = new Set<Promise<unknown>>();
  let acceptingSetups = true;
  const trackSetup = <T>(run: () => Promise<T>) => {
    if (!acceptingSetups) return undefined;
    const task = run();
    pendingSetups.add(task);
    const cleanup = () => pendingSetups.delete(task);
    void task.then(cleanup, cleanup);
    return task;
  };
  const drainSetups = async () => {
    await Promise.allSettled(pendingSetups);
  };

  const publish = <T extends { id: string } | null>(project: T) => {
    if (project) {
      const creation = initializing.get(project.id);
      if (creation) creation.published = true;
      deps.eventBus.emit("projects", "set", project);
    }
    return project;
  };
  const create = async (
    input: Parameters<typeof db.create>[0],
    initialize?: (project: Awaited<ReturnType<typeof db.create>>, publishProject: () => void) => Promise<void>,
  ) => {
    const id = input.id ?? crypto.randomUUID();
    return work.run(id, async (signal) => {
      // Hold explicit identities until initialization has either finished or rolled back.
      const project = await db.create({ ...input, id });
      const settled = Promise.withResolvers<void>();
      const creation = { published: false, readyToJoin: false, done: settled.promise };
      initializing.set(project.id, creation);
      try {
        await initialize?.(project, () => {
          signal.throwIfAborted();
          creation.readyToJoin = true;
          if (!creation.published) publish(project);
        });
        signal.throwIfAborted();
        return creation.published ? project : publish(project);
      } catch (error) {
        await deleteProject(project.id, creation.published);
        throw error;
      } finally {
        initializing.delete(project.id);
        settled.resolve();
      }
    });
  };
  const update: typeof db.update = (id, value) => work.run(id, async () => publish(await db.update(id, value)));
  const setDefaults: typeof db.setDefaults = (id, value) =>
    work.run(id, async () => publish(await db.setDefaults(id, value)));
  // Clients drop cascaded rows only after the database has removed them. Rows that point at
  // an extension instance go first, and the project goes last.
  const deleteProject = async (id: string, publishProject = true) => {
    const cascaded = await deps.syncService.cascadeDeletes("projects", id);
    const removed = await db.hardDelete(id);
    if (!removed) return false;
    const project = cascaded.pop();
    for (const row of cascaded) deps.eventBus.emit(row.table, "delete", { id: row.id });
    // Listeners read the instance scope to find the affected project, so send the full row.
    for (const instance of removed.extensionInstances) deps.eventBus.emit("extension_instances", "delete", instance);
    if (project && publishProject) deps.eventBus.emit(project.table, "delete", { id: project.id });
    return true;
  };
  return {
    ...createProjectReader(db, work),
    list: async () => (await db.list()).filter(({ id }) => !work.hidden(id)),
    create,
    update,
    setDefaults,
    delete: (id: string) => deleteProject(id),
    trackSetup,
    isSettingUp: (id: string) => initializing.has(id),
    ongoingSetup: (id: string) => {
      const setup = initializing.get(id);
      // Cloud discovery can publish project metadata before its folder or files are ready.
      return setup?.readyToJoin ? setup.done : undefined;
    },
    drainSetups,
    stopSetups: () => {
      acceptingSetups = false;
      return drainSetups();
    },
    work,
  };
};
