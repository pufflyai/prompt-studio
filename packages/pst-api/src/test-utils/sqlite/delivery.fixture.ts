import { publishTicketChanges } from "planner/testing/records";
import { publishResourceActivitySchema } from "pst-api-contracts";
import type { GroupCommit } from "pst-sync/records";
import type { Json } from "pst-sync-contracts";
import type { openChanges } from "./activity.fixture";
import type { openProject } from "./planner-host.fixture";

type Host = ReturnType<typeof openProject>;
type Access = ReturnType<Host["connect"]>;
type Pending = { operation: string; message: string };
// Capture Planner's actual labels, timestamp and retry key against the same
// owner revision used to validate the replacement. Never call Activity here.
async function capture(id: string, access: Access, group: GroupCommit, before: Json | undefined) {
  const after = group.edits[0]?.replace;
  if (!before || !after || group.edits.length !== 1) throw Error("Expected a single ticket replacement");
  let pending: Pending | undefined;
  const ctx = {
    projectId: "p",
    extensionId: "pstdio.planner",
    storage: access.storage,
    resources: access.resources,
    activity: {
      async publish(ref: { id: string }, input: unknown) {
        if (ref.id !== id) throw Error("Unexpected ticket");
        pending = {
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
  return pending;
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
    writer(id: string, access: Access) {
      let pending: Pending | undefined;
      const { storage, extensionStorageService } = host.connect("p", extensionId, async (group, before) => {
        pending = await capture(id, access, group, before);
        return pending?.message;
      });
      return {
        storage,
        extensionStorageService,
        async publish() {
          if (!pending) throw Error("Missing pending Activity");
          return send(pending);
        },
      };
    },
    recover: async () => {
      for (let pending = host.delivery.next(); pending; pending = host.delivery.next()) await send(pending);
    },
  };
}
