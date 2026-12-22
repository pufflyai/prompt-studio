import { expect, test } from "bun:test";
import type { RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import { readModelHostFixture } from "./read-models.fixture";

const component = (value: string) =>
  Array.from({ length: value.length }, (_, i) => value.charCodeAt(i).toString(16).padStart(4, "0")).join("");
const requestId = (value: string) => `review-request/${component(value)}`;
const outcomeId = (value: string) => `review-outcome/${component(value)}`;
const bundle: RecordReadModelBundle = {
  id: "review-pairs",
  version: 1,
  models: {
    requests: {
      kinds: ["review-request"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        answered: {
          type: "number",
          derive: {
            kind: "condition",
            cases: [{ when: { relation: "outcome", where: { field: "kind", op: "eq", value: "answered" } }, value: 1 }],
            otherwise: 0,
          },
        },
      },
      relations: { outcome: { model: "outcomes", on: [{ sourceField: "logical", targetField: "key" }] } },
    },
    outcomes: {
      kinds: ["review-outcome"],
      fields: {
        key: {
          type: "string",
          role: "key",
          derive: { kind: "itemKey", prefix: "review-outcome/", codec: "utf16hex-v1" },
        },
        kind: { type: "string", role: "key", path: ["kind"] },
      },
    },
  },
  plans: {
    page: {
      model: "requests",
      fields: ["logical", "answered"],
      orderBy: [{ field: "logical", direction: "asc" }],
      summaries: { counts: { metrics: { answered: { operation: "sum", field: "answered" } } } },
    },
  },
};

test("public Records keeps supplied point keys distinct from selected payload-pair keys in project and private files", async () => {
  const f = await readModelHostFixture({ admitInitial: false });
  try {
    for (const owner of [f.owner, { ...f.owner, space: { type: "private" as const, userId: "review-private" } }]) {
      await f.configure(owner, [bundle]);
      await f.records.registerKinds({ ...owner, kinds: { "review-request": {}, "review-outcome": {} } });
      const records = f.records.forOwner(owner);
      await records.commit({
        operationId: "supplied-key",
        edits: [
          {
            id: requestId("K"),
            kind: "review-request",
            replace: { id: "R", title: "Task", request: { kind: "task" } },
          },
          { id: outcomeId("K"), kind: "review-outcome", replace: { kind: "answered", requestId: "copied-ignored" } },
        ],
      });
      const prepared = await records.readModels.prepare({ bundle: bundle.id });
      try {
        const selected = await records.readModels.select({ binding: prepared.binding, plan: "page" });
        const page = await records.readModels.project({ selection: selected.selection });
        expect(page.rows).toEqual([{ id: requestId("K"), fields: { logical: "R", answered: 0 } }]);
        expect((await records.get(outcomeId("K")))?.value.kind).toBe("answered");
        const [hydrated] = await records.getMany(page.rows.map((row) => row.id));
        expect(hydrated?.value.id).toBe("R");
        expect(await records.get(outcomeId(String(hydrated!.value.id)))).toBeUndefined();
        await records.commit({
          operationId: "payload-key",
          edits: [
            { id: outcomeId("K"), kind: "review-outcome", delete: true },
            {
              id: outcomeId("R"),
              kind: "review-outcome",
              replace: { kind: "answered", requestId: "another-copied-id" },
            },
          ],
        });
        await expect(records.readModels.validate({ at: selected.at })).rejects.toMatchObject({
          code: "model_read_stale",
        });
        const current = await records.readModels.select({ binding: prepared.binding, plan: "page" });
        expect(
          (await records.readModels.summarize({ selection: current.selection, summary: "counts" })).metrics,
        ).toEqual({ answered: 1 });
        expect(await records.get(outcomeId("K"))).toBeUndefined();
        expect((await records.get(outcomeId("R")))?.value.kind).toBe("answered");
      } finally {
        await prepared.close();
      }
    }
  } finally {
    await f.close();
  }
});

test("an imported outcome joins by its exact project collection address even when the copied ID is wrong", async () => {
  const f = await readModelHostFixture({ admitInitial: false });
  try {
    const definition = structuredClone(bundle);
    definition.models.outcomes!.fields.key!.derive = {
      kind: "itemKey",
      codec: "project-collection-v1",
      prefix: "reviews",
    };
    await f.configure(f.owner, [definition]);
    await f.records.registerKinds({ ...f.owner, kinds: { "review-request": {}, "review-outcome": {} } });
    const records = f.records.forOwner(f.owner);
    const key = '🤔"\\]';
    const address = (project: string) => JSON.stringify(["project", project, "collection", "reviews", key]);
    await records.commit({
      operationId: "prepare",
      edits: [
        { kind: "review-request", id: "r", replace: { id: key } },
        { kind: "review-outcome", id: address("other"), replace: { kind: "answered", requestId: key } },
      ],
    });
    const read = async () => {
      const models = records.readModels;
      const prepared = await models.prepare({ bundle: bundle.id });
      try {
        const { selection } = await models.select({ binding: prepared.binding, plan: "page" });
        return (await models.project({ selection })).rows[0]!.fields.answered;
      } finally {
        await prepared.close();
      }
    };
    expect(await read()).toBe(0);
    const id = address(records.projectId);
    await records.commit({
      operationId: "answer",
      edits: [{ kind: "review-outcome", id, replace: { kind: "answered", requestId: "untrusted" } }],
    });
    expect(await read()).toBe(1);
    await records.commit({
      operationId: "cancel",
      edits: [{ kind: "review-outcome", id, replace: { kind: "cancelled" } }],
    });
    expect(await read()).toBe(0);
  } finally {
    await f.close();
  }
});
