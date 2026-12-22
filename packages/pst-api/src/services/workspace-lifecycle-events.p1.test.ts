import { expect } from "bun:test";
import { EventBus } from "../features/sync/event-bus";
import { testLocalServices } from "./local-services.test-fixture";
import { createWorkspaceService } from "./workspace-service";

testLocalServices("workspace lifecycle events follow each stored creation and deletion once", async (store) => {
  const project = await store.projects.create({ name: "Lifecycle" });
  const events: Array<[string, string]> = [];
  const service = createWorkspaceService({
    workspacesDb: store.workspaces,
    sessionsDb: store.sessions,
    eventBus: new EventBus(),
    onCreated: (workspace) => {
      events.push(["created", workspace.id]);
    },
    onDeleted: (workspace) => {
      events.push(["deleted", workspace.id]);
    },
  });
  const home = await service.ensureDefault({ project_id: project.id, name: "Home" });
  expect(await service.ensureDefault({ project_id: project.id, name: "Home" })).toMatchObject({ id: home.id });
  const workspace = await service.createStandalone({ project_id: project.id });
  await Promise.all([service.softDelete(workspace.id), service.softDelete(workspace.id)]);
  expect(events).toEqual([
    ["created", home.id],
    ["created", workspace.id],
    ["deleted", workspace.id],
  ]);
});
