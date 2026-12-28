import { AsyncLocalStorage } from "node:async_hooks";
import { publishTicketChanges } from "planner/testing/records";
import { publishResourceActivitySchema } from "pst-api-contracts";
import type { GroupCommit } from "pst-sync/records";
import type { Json } from "pst-sync-contracts";
import type { openChanges } from "./activity.fixture";
import type { openProject } from "./planner-host.fixture";

type Host = ReturnType<typeof openProject>;
type Access = ReturnType<Host["connect"]>;
type Pending = { operation: string; message: string };
type Context = { id: string; access: Access; pending?: Pending };
const context = new AsyncLocalStorage<Context>();

// Capture Planner's actual labels, timestamp and retry key against the same
// owner revision used to validate the replacement. Never call Activity here.
export async function prepare(group: GroupCommit, before: Json | undefined) {
  const command = context.getStore();
  if (!command) return;
  const after = group.edits[0]?.replace;
  if (!before || !after || group.edits.length !== 1) throw Error("Expected a single ticket replacement");
  command.pending = undefined;
  const ctx = {
    projectId: "p",
    extensionId: "pstdio.planner",
    storage: command.access.storage,
    resources: command.access.resources,
    activity: {
      async publish(ref: { id: string }, input: unknown) {
        if (ref.id !== command.id) throw Error("Unexpected ticket");
        command.pending = {
          operation: group.operationId,
          message: JSON.stringify({ id: ref.id, input: publishResourceActivitySchema.parse(input) }),
        };
      },
    },
  };
  type Params = Parameters<typeof publishTicketChanges>;
  await publishTicketChanges(
    ctx as unknown as Params[0],
    before as unknown as Params[1],
    after as unknown as Params[2],
  );
  return (command as Context).pending?.message;
}

export function deliverChanges(host: Host, entries: ReturnType<typeof openChanges>) {
  const extensionId = "pstdio.planner";
  const send = async ({ operation, message }: Pending) => {
    const { id, input } = JSON.parse(message);
    const request = publishResourceActivitySchema.parse(input);
    if (typeof id !== "string" || !id || request.kind !== "change") throw Error("Invalid pending Activity");
    const entry = await entries.append({ projectId: "p", extensionId, type: "ticket", id }, request, {
      type: "system",
      id: extensionId,
      name: extensionId,
      extensionId,
    });
    host.delivery.acknowledge(operation, message);
    return entry;
  };
  return {
    run: <T>(id: string, access: Access, task: () => Promise<T>) => context.run({ id, access }, task),
    publish: async () => {
      const pending = context.getStore()?.pending;
      if (!pending) throw Error("Missing pending Activity");
      return send(pending);
    },
    recover: async () => {
      for (let pending = host.delivery.next(); pending; pending = host.delivery.next()) await send(pending);
    },
  };
}
