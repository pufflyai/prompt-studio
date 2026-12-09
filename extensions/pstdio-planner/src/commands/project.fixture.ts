import { createMemoryStorage } from "@pstdio/sdk/testing";
import { createSessionResource, makeCommandContext } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";

export async function fixture() {
  const storage = createMemoryStorage();
  const settings: Record<string, unknown> = {
    "workflow.statuses": {
      completedStatusIds: ["done"],
      blockedStatusIds: ["blocked"],
      activeStatusIds: ["in-progress", "in-review"],
      mergeTargetStatusId: "done",
    },
  };
  let sequence = 0;
  const ctx: ReturnType<typeof makeCommandContext> = makeCommandContext({
    storage,
    params: {},
    overrides: {
      settings: {
        get: async (key) => settings[key] ?? "",
        all: async () => ({ ...settings }),
        set: async (key, value) => {
          settings[key] = value;
        },
      },
      workspaces: {
        list: async () => [],
        get: async (id: string) => ({
          id,
          project_id: "proj-1",
          root_path: `/workspace/${id}`,
          execution_kind: "local",
          provider_capabilities_json: { diff: true },
        }),
        create: async () => {
          sequence += 1;
          return { id: `workspace-${sequence}`, workspace_shorthand: `WS-${sequence}` };
        },
      } as never,
      sessions: {
        create: async () => ({ ...createSessionResource(), id: `session-${sequence}` }),
        get: async () => createSessionResource(),
      } as never,
    },
  });
  const ticket = (title: string, dependsOn: string[] = []) =>
    createTicketCommand.run(ctx, { title, statusId: "ready", dependsOn });
  return { ctx, storage, ticket };
}
