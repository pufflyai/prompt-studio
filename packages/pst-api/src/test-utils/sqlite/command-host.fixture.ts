import { existsSync } from "node:fs";
import { join } from "node:path";
import { updateTicketCommand } from "planner/testing/records";
import type { PublishResourceActivity } from "pst-api-contracts";
import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import { openCore } from "pst-db/test-fixtures";
import { openChanges } from "./activity.fixture";
import { createProject, openProject } from "./planner-host.fixture";

const projectId = "p",
  extensionId = "pstdio.planner";
export async function createCommandProject(root: string, count: number, seed?: Parameters<typeof createProject>[3]) {
  if (existsSync(join(root, "activity.sqlite"))) throw Error("Existing Activity");
  await createProject(root, count, "local", seed);
  using core = openCore(root, "existing");
  using entries = openChanges(root);
  core.db.run("CREATE TABLE activity_owner(singleton INTEGER PRIMARY KEY CHECK(singleton=1),identity TEXT NOT NULL)");
  core.db.run("INSERT INTO activity_owner VALUES(1,?)", [entries.incarnation]);
}

function changes(root: string) {
  if (!existsSync(join(root, "activity.sqlite"))) throw Error("Missing Activity");
  using core = openCore(root, "existing");
  const expected = core.db
    .query<{ identity: string }, []>("SELECT identity FROM activity_owner WHERE singleton=1")
    .get();
  const entries = openChanges(root);
  if (expected?.identity !== entries.incarnation) {
    entries[Symbol.dispose]();
    throw Error("Mismatched Activity");
  }
  return entries;
}

export function openCommandProject(root: string) {
  const host = openProject(root, "local");
  try {
    const access = host.connect(projectId, extensionId);
    const entries = changes(root);
    const resource = (id: string) => ({ projectId, extensionId, type: "ticket", id });
    const check = () => {
      if (!host.work.canRead(projectId)) throw Error("Unavailable owner");
    };
    const move = async (id: string, status: string) =>
      host.work.run(projectId, async () => {
        check();
        let activityId: string | undefined;
        const ctx = {
          projectId,
          extensionId,
          storage: access.storage,
          resources: access.resources,
          settings: access.settings([]),
          activity: {
            async publish(ref: ResourceRef, input: PublishResourceActivity) {
              if (
                ref.projectId !== projectId ||
                ref.extensionId !== extensionId ||
                ref.type !== "ticket" ||
                ref.id !== id ||
                input.kind !== "change"
              )
                throw Error("Invalid change");
              const entry = await entries.append(ref, input, {
                type: "system",
                id: extensionId,
                name: extensionId,
                extensionId,
              });
              activityId = entry.id;
              return entry;
            },
          },
          events: {
            async emit(_event: unknown, value: { ticketId?: string }) {
              if (value.ticketId !== id) throw Error("Unexpected event");
              host.eventBus.emit("planner", "set", { ticketId: id, activityId });
            },
          },
        };
        const ticket = await updateTicketCommand.run(ctx as unknown as Parameters<typeof updateTicketCommand.run>[0], {
          id,
          status,
        });
        return { ticket, activityId };
      });
    return {
      ...access,
      eventBus: host.eventBus,
      work: host.work,
      move,
      api: host.api,
      async change(id: string, key: string) {
        check();
        return entries.get(resource(id), key);
      },
      [Symbol.dispose]() {
        entries[Symbol.dispose]();
        host[Symbol.dispose]();
      },
    };
  } catch (error) {
    host[Symbol.dispose]();
    throw error;
  }
}
