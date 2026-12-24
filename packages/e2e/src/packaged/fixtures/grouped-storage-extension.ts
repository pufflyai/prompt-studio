import {
  accountEvents,
  defineArtifactMount,
  defineCommand,
  defineExtension,
  defineHook,
  defineResourceKind,
  params,
  type RecordCommit,
  resourceEvents,
} from "@pstdio/sdk/extensions";
import { collectionObservation, offlineCollection } from "./collection-observation-command";
import { indexedRows, queryRecords } from "./grouped-storage-queries";

const read = defineCommand({
  id: "read",
  title: "Read shared notes",
  async run(ctx) {
    const records = ctx.storage.records;
    const [note, caption] = await records.getMany(["note", "caption"]);
    return { note, caption };
  },
});
const documents = defineArtifactMount({ id: "documents", path: "documents", label: "Documents" });
const writeFile = defineCommand({
  id: "write-file",
  title: "Write shared file",
  mutating: true,
  params: { path: params.text({ required: true }), content: params.text({ required: true }) },
  run: (ctx, input) => ctx.artifacts.mount(documents.id).writeText(input.path, input.content),
});
const readFile = defineCommand({
  id: "read-file",
  title: "Read shared file",
  params: { path: params.text({ required: true }) },
  run: (ctx, input) => ctx.artifacts.mount(documents.id).readText(input.path),
});

const stage = defineCommand({
  id: "stage",
  title: "Stage a note image",
  mutating: true,
  params: { operationId: params.text({ required: true }), content: params.text({ required: true }) },
  run: (ctx, input) =>
    ctx.storage.assets.stage({
      operationId: input.operationId,
      source: new Blob([input.content], { type: "application/example" }),
    }),
});

const commit = defineCommand({
  id: "commit",
  title: "Save shared notes",
  mutating: true,
  params: { group: params.json<RecordCommit, { required: true }>({ required: true }) },
  run: (ctx, { group }) => ctx.storage.records.commit(group),
});

const outcome = defineCommand({
  id: "outcome",
  title: "Read a durable save outcome",
  params: { operationId: params.text({ required: true }) },
  run: (ctx, { operationId }) => ctx.storage.records.outcome(operationId),
});

const checkReadCache = defineCommand({
  id: "check-read-cache",
  title: "Check record reads across unrelated saves",
  mutating: true,
  async run(ctx) {
    const records = ctx.storage.records;
    const before = await records.get("caption");
    await records.commit({ operationId: "fixed", edits: [{ id: "fixed", kind: "value", replace: { saved: true } }] });
    for (let index = 0; index < 20; index++) {
      const recordId = `unrelated-${index}`;
      await records.commit({
        operationId: `unrelated-${index}`,
        edits: [{ id: recordId, kind: "value", replace: { index } }],
      });
    }
    const reads = [];
    for (let repeat = 0; repeat < 3; repeat++)
      reads.push({ record: await records.get("caption"), fixed: (await records.get("fixed"))?.value });
    return { before, reads };
  },
});

const allocate = defineCommand({
  id: "allocate",
  title: "Allocate identity",
  mutating: true,
  run: (ctx) =>
    ctx.resources.allocate({ kind: "note", operationId: "allocate", record: { kind: "note", value: { body: "" } } }),
});
const identity = defineCommand({
  id: "identity",
  title: "Read identity",
  params: { id: params.text({ required: true }) },
  run: (ctx, { id }) => ctx.resources.identity({ kind: "note", id }),
});
const find = defineCommand({
  id: "find-number",
  title: "Find identity",
  params: { shorthand: params.text({ required: true }) },
  run: (ctx, { shorthand }) => ctx.resources.findByShorthand({ kind: "note", shorthand }),
});
// Sync events stay in memory. Saving them would change the sync status the hook observes.
const syncEvents: string[] = [];
const recordSyncEvent = defineHook({
  id: "record-sync-event",
  event: accountEvents.projectSyncChanged,
  run: (_ctx, payload) => {
    syncEvents.push(payload.state);
  },
});
const syncHistory = defineCommand({
  id: "sync-history",
  title: "Read sync status events",
  run: async (ctx) => ({ events: syncEvents, current: await ctx.account.projectSyncStatus() }),
});
// The compiled host must expose this public event reference as well as the methods.
const numberEvent = defineCommand({ id: "number-event", title: "Number event", run: () => resourceEvents.renumbered });
const seedQueryRecords = defineCommand({
  id: "seed-query-records",
  title: "Seed selected records",
  mutating: true,
  run: (ctx) =>
    ctx.storage.records.commit({
      operationId: "seed-query-records",
      edits: [3, 1, 2].map((rank) => ({
        id: `indexed-${rank}`,
        kind: "item",
        replace: { state: "ready", rank, body: rank === 1 ? "full \ud800 value" : "full\u0000value" },
      })),
    }),
});
export default defineExtension({
  storage: {
    kinds: {
      note: { text: ["/body"] },
      value: {},
      item: {},
      observation: {},
    },
    readModels: [indexedRows],
  },
  artifactMounts: [documents],
  resourceKinds: [defineResourceKind({ id: "note", prefix: "NR" })],
  commands: [
    collectionObservation,
    offlineCollection,
    read,
    writeFile,
    readFile,
    stage,
    commit,
    outcome,
    checkReadCache,
    allocate,
    identity,
    find,
    numberEvent,
    syncHistory,
    seedQueryRecords,
    queryRecords,
  ],
  hooks: [recordSyncEvent],
});
