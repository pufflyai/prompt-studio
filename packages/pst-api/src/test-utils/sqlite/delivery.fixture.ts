import { isDeepStrictEqual } from "node:util";
import { publishTicketChanges } from "planner/testing/records";
import { publishResourceActivitySchema } from "pst-api-contracts";
import type { GroupCommit } from "pst-sync/records";
import type { Json, StorageQueryPage, StorageRecordQuery } from "pst-sync-contracts";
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
  // Planner hashes display labels into the retry key. Both the worker
  // and recovery must see the definitions used by this exact save.
  let definitions: { request: StorageRecordQuery; page: StorageQueryPage } | undefined;
  const { storage } = access;
  const ctx = {
    projectId: "p",
    extensionId: "pstdio.planner",
    storage: {
      ...storage,
      records: {
        ...storage.records,
        async query(request: StorageRecordQuery) {
          const page = await storage.records.query(request);
          if (request.index === "definitions:ticket-statuses") definitions = structuredClone({ request, page });
          return page;
        },
      },
    },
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
  return {
    pending,
    statusPage(request: StorageRecordQuery) {
      if (definitions && isDeepStrictEqual(definitions.request, request)) return structuredClone(definitions.page);
    },
  };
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
      let captured: Awaited<ReturnType<typeof capture>> | undefined;
      const { storage, extensionStorageService } = host.connect("p", extensionId, async (group, before) => {
        captured = await capture(id, access, group, before);
        return captured.pending?.message;
      });
      return {
        storage,
        extensionStorageService,
        statusPage: (request: StorageRecordQuery) => captured?.statusPage(request),
        async publish() {
          const pending = captured?.pending;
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
