import {
  type AssetReference,
  defineCommand,
  defineExtension,
  defineResourceKind,
  params,
  type RecordCommit,
  type RecordView,
} from "@pstdio/sdk/extensions";

const shape = {
  title: "Before",
  status: "ready",
  nested: { left: 1, right: 1 },
  items: [
    { id: "a", title: "A" },
    { id: "b", title: "B" },
  ],
  body: "first\nlast",
};

const seed = defineCommand({
  id: "seed-acceptance",
  title: "Seed acceptance records",
  mutating: true,
  async run(ctx) {
    const { records } = ctx.storage;
    let position: string | null = null;
    const cards = ["a", "b", "c"].map((key) => {
      position = records.positions.between(position, null);
      return { id: `card-${key}`, kind: "card", replace: { position } };
    });
    return records.commit({
      operationId: records.ids.create(),
      edits: [
        { id: "shape", kind: "shape", replace: shape },
        ...cards,
        ...["atomic-a", "atomic-b"].map((id) => ({ id, kind: "entry", replace: { version: 0 } })),
      ],
    });
  },
});
const edit = defineCommand({
  id: "edit-acceptance",
  title: "Edit independent fields offline",
  mutating: true,
  params: { side: params.text({ required: true }) },
  async run(ctx, { side }) {
    const { records } = ctx.storage;
    const row = await records.get("shape");
    if (!row || (side !== "left" && side !== "right")) throw new Error("Missing acceptance shape or side");
    const left = side === "left";
    const index = left ? 0 : 6;
    const value = row.value as typeof shape;
    return records.commit({
      operationId: records.ids.create(),
      observed: row.at,
      edits: [
        {
          id: row.id,
          kind: row.kind,
          set: {
            [left ? "/title" : "/status"]: left ? "Left title" : "right",
            [`/nested/${side}`]: 2,
            "/items": value.items.map((item) =>
              item.id === (left ? "a" : "b") ? { ...item, title: `Edited ${item.id.toUpperCase()}` } : item,
            ),
          },
          text: {
            "/body": [
              { kind: "text.delete", index, count: left ? 5 : 4 },
              { kind: "text.insert", index, text: left ? "FIRST" : "LAST" },
            ],
          },
        },
      ],
    });
  },
});
const migrate = defineCommand({
  id: "migrate-acceptance",
  title: "Migrate the same sources offline",
  mutating: true,
  async run(ctx) {
    const { records } = ctx.storage;
    const ids: string[] = [];
    await records.migrate(1, async (_, migration) => {
      for (const key of ["source-a", "source-b"]) {
        const id = migration.id(key);
        ids.push(id);
        await records.commit({ operationId: id, edits: [{ kind: "import", id, replace: { imported: key } }] });
      }
    });
    return ids;
  },
});
const move = defineCommand({
  id: "move-acceptance",
  title: "Move the same cards offline",
  mutating: true,
  async run(ctx) {
    const { records } = ctx.storage;
    const [before, after] = await records.getMany(["card-b", "card-c"]);
    if (!before || !after) throw new Error("Missing cards");
    return records.commit({
      operationId: records.ids.create(),
      observed: before.at,
      edits: ["card-a", "card-c"].map((id) => ({
        id,
        kind: "card",
        set: { "/position": records.positions.between(String(before.value.position), String(after.value.position)) },
      })),
    });
  },
});
const item = ({ id, value }: RecordView) => ({ recordId: id, value });
const read = defineCommand({
  id: "read-acceptance",
  title: "Read acceptance records",
  async run(ctx) {
    const { records } = ctx.storage;
    const [shape, a, b, c, one, two] = await records.getMany([
      "shape",
      "card-a",
      "card-b",
      "card-c",
      "atomic-a",
      "atomic-b",
    ]);
    if (!shape || !a || !b || !c || !one || !two) throw new Error("Missing acceptance records");
    const imported = await records.query({ kind: "import", limit: 100 });
    return {
      shape: item(shape),
      cards: [a, b, c]
        .sort((a, b) => {
          const left = String(a.value.position);
          const right = String(b.value.position);
          if (left === right) return 0;
          return left < right ? -1 : 1;
        })
        .map(item),
      migrated: imported.rows.map(item),
      atomic: [one.value.version, two.value.version],
    };
  },
});
const atomic = defineCommand({
  id: "atomic-acceptance",
  title: "Save an atomic record pair",
  mutating: true,
  params: { version: params.number({ required: true }) },
  run: (ctx, { version }) =>
    ctx.storage.records.commit({
      operationId: ctx.storage.records.ids.create(),
      edits: ["atomic-a", "atomic-b"].map((id) => ({ id, kind: "entry", replace: { version } })),
    }),
});
const advanceRevisions = defineCommand({
  id: "advance-acceptance-revisions",
  title: "Advance local record revisions",
  mutating: true,
  params: { round: params.number({ required: true }) },
  async run(ctx, { round }) {
    // Keep every public save and its group boundary; the host serializes writes to this owner.
    // Submit bounded batches so fixture scheduling does not add a promise round trip per save.
    const operationIds: string[] = [];
    const commitTick = async (tick: number) => {
      const operationId = ctx.storage.records.ids.create();
      operationIds.push(operationId);
      await ctx.storage.records.commit({
        operationId,
        edits: Array.from({ length: 8 }, (_, index) => ({
          kind: "entry",
          id: `large-${index}`,
          set: { "/compactionTick": round * 126 + tick },
        })),
      });
    };
    for (let start = 0; start < 125; start += 8) {
      const admitted = Array.from({ length: Math.min(8, 125 - start) }, (_, offset) => commitTick(start + offset));
      const results = await Promise.allSettled(admitted);
      const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
      if (failures.length) throw new AggregateError(failures, "Acceptance marker saves failed");
    }
    // This final save follows every admitted group, preserving the caller-visible final tick.
    await commitTick(125);
    return { operationIds };
  },
});
const readRecords = defineCommand({
  id: "read-acceptance-records",
  title: "Read an atomic record snapshot",
  params: { ids: params.json<string[], { required: true }>({ required: true }) },
  async run(ctx, { ids }) {
    const rows = await ctx.storage.records.getMany(ids);
    return rows.map((row) => ({ recordId: row?.id, value: row?.value.value }));
  },
});
const readAsset = defineCommand({
  id: "read-acceptance-asset",
  title: "Read the offline referenced asset",
  async run(ctx) {
    const row = await ctx.storage.records.get("offline-asset");
    if (!row?.value.$asset) throw new Error("Offline asset reference is missing");
    return new Response(await ctx.storage.assets.read(row.value.$asset as unknown as AssetReference)).text();
  },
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

const allocate = defineCommand({
  id: "allocate",
  title: "Allocate identity",
  mutating: true,
  run: (ctx) =>
    ctx.resources.allocate({
      kind: "note",
      operationId: ctx.storage.records.ids.create(),
      record: { kind: "entry", value: {} },
    }),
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

export default defineExtension({
  storage: { kinds: { shape: { text: ["/body"] }, entry: {}, card: {}, import: {} } },
  resourceKinds: [defineResourceKind({ id: "note", prefix: "NR" })],
  commands: [
    advanceRevisions,
    readRecords,
    seed,
    edit,
    migrate,
    move,
    read,
    atomic,
    readAsset,
    stage,
    commit,
    allocate,
    identity,
    find,
  ],
});
