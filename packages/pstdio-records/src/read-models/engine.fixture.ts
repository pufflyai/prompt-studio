import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import type { JsonObject } from "../core/types";
import { openStore } from "../store/store";
import { ReadModelEngine } from "./engine";
import type { ModelBundle } from "./types";

export const ticketModel: ModelBundle = {
  id: "tickets",
  version: 1,
  inputs: { statuses: { type: "array", source: "parameter" } },
  models: {
    tickets: {
      kinds: ["planner/ticket"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        position: { type: "string", role: "key", path: ["position"] },
        status: { type: "string", role: "key", path: ["status"] },
        group: {
          type: "string",
          role: "key",
          derive: { kind: "enum", field: "status", optionsParameter: "statuses", mode: "group" },
        },
        bucket: { type: "string", role: "key", path: ["bucket"] },
        archived: { type: "boolean", path: ["archived"] },
        points: { type: "number", path: ["points"] },
      },
    },
  },
  plans: {
    active: {
      model: "tickets",
      parameters: { status: { type: "string" } },
      fields: ["logical", "position", "status", "archived", "points"],
      where: {
        all: [
          { field: "archived", op: "eq", value: false },
          { field: "status", op: "eq", value: { parameter: "status" } },
        ],
      },
      orderBy: [
        { field: "position", direction: "asc" },
        { field: "logical", direction: "asc" },
      ],
      summaries: { total: { fingerprint: ["status", "points"] } },
    },
    all: {
      model: "tickets",
      fields: ["logical", "position", "status", "archived", "points"],
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: {
        counts: {
          groupBy: ["group", "bucket"],
          metrics: {
            sum: { operation: "sum", field: "points" },
            min: { operation: "min", field: "points" },
            max: { operation: "max", field: "points" },
          },
          fingerprint: ["points"],
        },
      },
    },
    descending: {
      model: "tickets",
      fields: ["position", "points"],
      orderBy: [
        { field: "points", direction: "desc" },
        { field: "position", direction: "asc" },
      ],
    },
  },
};

export const modelFixture = async (rows: JsonObject[] = []) => {
  const home = await mkdtemp(join(tmpdir(), "ps1496-model-"));
  let store = openStore({ path: join(home, "records.db"), schema: { "planner/ticket": {} } });
  let engine = new ReadModelEngine({ store, owner: "planner", bundles: [ticketModel] });
  const put = async (id: string, value: JsonObject) => {
    store.commit({ puts: [{ ...emptyRecord(id, "planner/ticket"), val: value }] });
    await store.durable();
  };
  for (let start = 0; start < rows.length; start += 200) {
    store.commit({
      puts: rows.slice(start, start + 200).map((value, index) => ({
        ...emptyRecord(`planner:${String(start + index).padStart(6, "0")}`, "planner/ticket"),
        val: value,
      })),
    });
    await store.durable();
  }
  return {
    home,
    get store() {
      return store;
    },
    get engine() {
      return engine;
    },
    put,
    prepare: () => engine.prepare({ bundle: "tickets", parameters: { statuses: ["todo", "done"] } }),
    async reopen() {
      await engine.close();
      store.close();
      store = openStore({ path: join(home, "records.db"), schema: { "planner/ticket": {} } });
      engine = new ReadModelEngine({ store, owner: "planner", bundles: [ticketModel] });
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
