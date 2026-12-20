import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, RecordReadModelBundle } from "@pstdio/sdk/extensions";
import { runValue } from "./run-payload";

const key = (...path: string[]) => ({ path, type: "string", role: "key" }) as const;
const unfinished = [
  { field: "runId", op: "notEmpty" },
  { field: "requestId", op: "notEmpty" },
  {
    any: [
      { field: "status", op: "missing" },
      { field: "pendingId", op: "notEmpty" },
    ],
  },
] as const;
const above = { field: "runId", op: "gt", value: { parameter: "after" } } as const;
const below = { field: "runId", op: "lte", value: { parameter: "through" } } as const;
const page = { model: "runs", orderBy: [{ field: "runId", direction: "asc" }], fields: ["runId"] } as const;
const text = { type: "string" } as const;
export const recoveryModel = {
  id: "run-recovery",
  version: 1,
  models: {
    runs: {
      kinds: ["runs"],
      fields: {
        runId: key("runId"),
        requestId: key("requestId"),
        status: key("summary", "status"),
        pendingId: key("pendingResult", "id"),
      },
    },
  },
  plans: {
    all: { ...page, where: { all: unfinished } },
    after: { ...page, parameters: { after: text }, where: { all: [...unfinished, above] } },
    through: { ...page, parameters: { through: text }, where: { all: [...unfinished, below] } },
    between: { ...page, parameters: { after: text, through: text }, where: { all: [...unfinished, above, below] } },
  },
} as const satisfies RecordReadModelBundle;
async function recoveryPage({ records: { readModels } }: ExtensionStorageApi, after?: string, through?: string) {
  const prepared = await readModels.prepare({ bundle: recoveryModel.id });
  try {
    const lower = after ? "after" : "all";
    const upper = after ? "between" : "through";
    const plan = through ? upper : lower;
    const args = { ...(after ? { after } : {}), ...(through ? { through } : {}) };
    const { selection } = await readModels.select({ binding: prepared.binding, plan, args });
    return await readModels.project({ selection, limit: 100 });
  } finally {
    await prepared.close();
  }
}

export async function* unfinishedRuns(store: ExtensionStorageApi, after?: string, through?: string) {
  while (true) {
    const page = await recoveryPage(store, after, through);
    const addresses = page.rows.flatMap(({ id, fields }) =>
      typeof fields.runId === "string" && id === projectRecordId(store.records.projectId, `run:${fields.runId}`)
        ? [id]
        : [],
    );
    if (addresses.length)
      for (const row of await store.records.getMany(addresses)) {
        const record = row ? runValue(row.value) : undefined;
        if (record && (!record.summary || record.pendingResult)) yield record;
      }
    // Run IDs are immutable UUIDs. Seek pagination permits collector admissions
    // and completed summaries to change the owner revision between pages.
    const last = page.rows.at(-1)?.fields.runId;
    if (page.rows.length < 100 || typeof last !== "string") return;
    after = last;
  }
}
