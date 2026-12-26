import { expect, test } from "bun:test";
import { reviewFixture } from "./relation.fixture";
import type { ModelBundle } from "./types";

const keys = {
  logical: { type: "string", role: "key", path: ["id"] },
  links: { type: "array", path: ["links"] },
  active: { type: "boolean", path: ["active"] },
} as const;
const related = (relation: string) =>
  ({
    type: "boolean",
    derive: {
      kind: "condition",
      cases: [{ when: { relation, where: { field: "active", op: "eq", value: true } }, value: true }],
      otherwise: false,
    },
  }) as const;
const definition: ModelBundle = {
  id: "graph",
  version: 1,
  models: {
    nodes: { kinds: ["planner/ticket"], fields: keys },
    tickets: {
      kinds: ["planner/ticket"],
      fields: { ...keys, parent: related("parents"), child: related("children") },
      relations: {
        parents: { model: "nodes", on: [{ sourceField: "links", targetField: "logical", op: "contains" }] },
        children: { model: "nodes", on: [{ sourceField: "logical", targetField: "links", op: "containedBy" }] },
      },
    },
  },
  plans: {
    list: {
      model: "tickets",
      fields: ["logical", "parent", "child"],
      orderBy: [{ field: "logical", direction: "asc" }],
    },
  },
};

test("a maintained link uses both current posting directions after edits, reopens and deletes", async () => {
  const f = await reviewFixture(definition);
  const entry = (id: string, links: string[] = [], active = true) => ({
    id,
    kind: "planner/ticket",
    value: { id, links, active },
  });
  const read = async () => {
    const ready = await f.prepare();
    try {
      const { selection } = await f.engine.select({ binding: ready.binding, plan: "list" });
      const { rows } = await f.engine.project({ selection });
      return rows.map(({ fields }) => [fields.logical, fields.parent, fields.child]);
    } finally {
      await ready.close();
    }
  };
  try {
    await f.commit([entry("a"), entry("b"), entry("c", ["a", "a", "missing"])]);
    expect(await read()).toEqual([
      ["a", false, true],
      ["b", false, false],
      ["c", true, false],
    ]);
    await f.commit([entry("a", [], false)]);
    expect(await read()).toEqual([
      ["a", false, true],
      ["b", false, false],
      ["c", false, false],
    ]);
    await f.reopen();
    await f.commit([entry("c", ["b"])]);
    expect(await read()).toEqual([
      ["a", false, false],
      ["b", false, true],
      ["c", true, false],
    ]);
    await f.commit([entry("c", ["b"], false)]);
    expect(await read()).toEqual([
      ["a", false, false],
      ["b", false, false],
      ["c", true, false],
    ]);
    await f.commit([entry("c", ["b"])]);
    expect((await read())[1]).toEqual(["b", false, true]);
    await f.commit([{ id: "c", kind: "planner/ticket" }]);
    expect(await read()).toEqual([
      ["a", false, false],
      ["b", false, false],
    ]);
  } finally {
    await f.close();
  }
});

test("a related change reaches links beyond the first invalidation page", async () => {
  const bundle = {
    ...definition,
    plans: {
      linked: { ...definition.plans.list, where: { field: "parent", op: "eq", value: true }, summaries: { total: {} } },
    },
  } as const;
  const f = await reviewFixture(bundle);
  const target = { id: "target", kind: "planner/ticket" };
  const count = async () => {
    const ready = await f.prepare();
    try {
      const { selection } = await f.engine.select({ binding: ready.binding, plan: "linked" });
      return (await f.engine.summarize({ selection, summary: "total" })).count;
    } finally {
      await ready.close();
    }
  };
  try {
    await f.commit(
      Array.from({ length: 501 }, (_, n) => ({
        id: `row${n}`,
        kind: target.kind,
        value: { id: `row${n}`, links: [target.id] },
      })),
    );
    expect(await count()).toBe(0);
    await f.commit([{ ...target, value: { id: target.id, active: true } }]);
    expect(await count()).toBe(501);
    await f.commit([target]);
    expect(await count()).toBe(0);
  } finally {
    await f.close();
  }
});

test("relation scopes preserve a projected field named data in both models", async () => {
  const fields = { data: { type: "string", role: "key", path: ["id"] } } as const;
  const f = await reviewFixture({
    id: "graph",
    version: 1,
    models: {
      nodes: { kinds: ["planner/ticket"], fields },
      tickets: {
        kinds: ["planner/ticket"],
        fields,
        relations: { node: { model: "nodes", on: [{ sourceField: "data", targetField: "data" }] } },
      },
    },
    plans: {
      list: {
        model: "tickets",
        fields: ["data"],
        where: { relation: "node", where: { field: "data", op: "eq", value: "a" } },
        orderBy: [{ field: "data", direction: "asc" }],
      },
    },
  });
  try {
    await f.commit(["a", "b"].map((id) => ({ id, kind: "planner/ticket", value: { id } })));
    const ready = await f.prepare();
    try {
      const { selection } = await f.engine.select({ binding: ready.binding, plan: "list" });
      const { rows } = await f.engine.project({ selection });
      expect(rows.map(({ fields }) => fields.data)).toEqual(["a"]);
    } finally {
      await ready.close();
    }
  } finally {
    await f.close();
  }
});
