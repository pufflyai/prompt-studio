import { defineCommand, type RecordReadModelBundle } from "@pstdio/sdk/extensions";

const plan = {
  model: "items",
  fields: ["rank"],
  orderBy: [{ field: "rank", direction: "asc" }],
  summaries: { count: {} },
} as const;
export const indexedRows: RecordReadModelBundle = {
  id: "indexed",
  version: 1,
  models: {
    items: {
      kinds: ["item"],
      fields: {
        state: { type: "string", role: "key", path: ["state"] },
        rank: { type: "number", path: ["rank"] },
        ready: {
          type: "boolean",
          derive: {
            kind: "expression",
            expression: { op: "equalsIgnoreCase", args: [{ field: "state" }, { literal: "READY" }] },
          },
        },
        rankText: { type: "string", role: "key", path: ["rank"], derive: { kind: "string" } },
        includesTwo: {
          type: "boolean",
          derive: {
            kind: "expression",
            expression: { op: "textContains", args: [{ field: "rankText" }, { literal: "2" }] },
          },
        },
      },
    },
  },
  plans: {
    ready: {
      ...plan,
      where: { all: [{ field: "ready", op: "eq", value: true }, { not: { field: "rank", op: "lt", value: 1 } }] },
    },
    scalar: { ...plan, where: { field: "includesTwo", op: "eq", value: true } },
  },
};
export const queryRecords = defineCommand({
  id: "query-records",
  title: "Read selected records",
  async run(ctx) {
    const { records } = ctx.storage;
    const models = records.readModels;
    const prepared = await models.prepare({ bundle: indexedRows.id });
    try {
      const { binding } = prepared;
      const { selection, at } = await models.select({ binding, plan: "ready" });
      const page = await models.project({ selection, limit: 2 });
      const scalar = await models.select({ binding, plan: "scalar", at });
      return {
        page,
        next: await models.project({ selection, after: page.after, limit: 2 }),
        rows: await records.getMany(page.rows.map((r) => r.id)),
        count: await models.summarize({ selection, summary: "count" }),
        scalarText: await models.project({ selection: scalar.selection, fields: ["rank"], limit: 2 }),
      };
    } finally {
      await prepared.close();
    }
  },
});
