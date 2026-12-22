import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import type { JsonObject } from "../core/types";
import { openStore } from "../store/store";
import { ReadModelEngine } from "./engine";

export const membershipDefinition = {
  id: "navigation",
  version: 1,
  models: {
    ticket: {
      kinds: ["planner/ticket"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        shorthand: { type: "string", role: "key", path: ["shorthand"] },
        position: { type: "string", role: "key", path: ["position"] },
        aliases: { type: "array", path: ["aliases"] },
      },
    },
  },
  plans: {
    dependencies: {
      model: "ticket",
      parameters: { refs: { type: "strings" } },
      fields: ["logical", "aliases"],
      where: {
        any: [
          { field: "logical", op: "in", value: { parameter: "refs" } },
          { field: "shorthand", op: "in", value: { parameter: "refs" } },
          { field: "aliases", op: "overlaps", value: { parameter: "refs" } },
        ],
      },
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { count: {} },
    },
  },
};

export const membershipFixture = async (
  rows: { item: string; value: JsonObject }[] = [],
  definition: unknown = membershipDefinition,
) => {
  const home = await mkdtemp(join(tmpdir(), "ps1496-membership-"));
  let store = openStore({ path: join(home, "records.db"), schema: { "planner/ticket": {} } });
  let engine = new ReadModelEngine({ store, owner: "planner", bundles: [], valueRoot: join(home, "values") });
  const configure = () => engine.setBundles([engine.validateDefinition(definition)]);
  try {
    configure();
    for (const row of rows) store.commit({ puts: [{ ...emptyRecord(row.item, "planner/ticket"), val: row.value }] });
    await store.durable();
  } catch (error) {
    await engine.close();
    store.close();
    await rm(home, { recursive: true, force: true });
    throw error;
  }
  return {
    home,
    get store() {
      return store;
    },
    get engine() {
      return engine;
    },
    async put(item: string, value: JsonObject) {
      store.commit({ puts: [{ ...emptyRecord(item, "planner/ticket"), val: value }] });
      await store.durable();
    },
    async remove(item: string) {
      store.commit({ puts: [{ ...emptyRecord(item, "planner/ticket"), deleted: true, vdeleted: true }] });
      await store.durable();
    },
    async select(refs: string[]) {
      const prepared = await engine.prepare({ bundle: "navigation" });
      try {
        return {
          ...(await engine.select({ binding: prepared.binding, plan: "dependencies", args: { refs } })),
          close: prepared.close,
        };
      } catch (error) {
        await prepared.close();
        throw error;
      }
    },
    async reopen() {
      await engine.close();
      store.close();
      store = openStore({ path: join(home, "records.db"), schema: { "planner/ticket": {} } });
      engine = new ReadModelEngine({ store, owner: "planner", bundles: [], valueRoot: join(home, "values") });
      configure();
    },
    async pause() {
      await engine.close();
      store.close();
    },
    async close() {
      try {
        await engine.close();
      } finally {
        store.close();
        await rm(home, { recursive: true, force: true });
      }
    },
  };
};
