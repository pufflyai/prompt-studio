import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import type { JsonObject } from "../core/types";
import { openStore } from "../store/store";
import { ReadModelEngine } from "./engine";
import type { ModelBundle } from "./types";

export const profileFixture = async (definition: ModelBundle, rows: JsonObject[], parameters: JsonObject = {}) => {
  const home = await mkdtemp(join(tmpdir(), "ps1496-profiles-"));
  const path = join(home, "records.db");
  const root = join(home, "values");
  const schema = { "planner/ticket": {} };
  let store = openStore({ path, schema });
  const createEngine = () => new ReadModelEngine({ store, owner: "planner", bundles: [definition], valueRoot: root });
  let engine = createEngine();
  const put = async (id: string, value: JsonObject) => {
    store.commit({ puts: [{ ...emptyRecord(id, "planner/ticket"), val: value }] });
    await store.durable();
  };
  for (const [index, value] of rows.entries()) await put(`planner:${String(index).padStart(6, "0")}`, value);
  return {
    home,
    root,
    get store() {
      return store;
    },
    get engine() {
      return engine;
    },
    put,
    prepare: () => engine.prepare({ bundle: definition.id, parameters }),
    async select(plan = "all") {
      const prepared = await engine.prepare({ bundle: definition.id, parameters });
      try {
        return { ...(await engine.select({ binding: prepared.binding, plan })), close: prepared.close };
      } catch (error) {
        await prepared.close();
        throw error;
      }
    },
    async reopen() {
      await engine.close();
      store.close();
      store = openStore({ path, schema });
      engine = createEngine();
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
