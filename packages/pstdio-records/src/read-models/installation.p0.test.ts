import { expect, spyOn, test } from "bun:test";
import { ReadModelEngine } from "./engine";
import { modelFixture, ticketModel } from "./engine.fixture";

const values = [{ id: "source", status: "todo", position: "a", body: "installation-cache-body-probe" }];
const revision = { sourceRef: "owned-candidate-v2" };
const replacement = { ...ticketModel, version: 2 };
const parameters = { statuses: ["todo", "done"] };
const decodedBodies = () => {
  let count = 0;
  const parse = JSON.parse;
  const spy = spyOn(JSON, "parse").mockImplementation((text, reviver) => {
    if (text.includes("installation-cache-body-probe")) count++;
    return parse(text, reviver);
  });
  return { count: () => count, close: () => spy.mockRestore() };
};
const begin = (engine: ReadModelEngine, checkAdmitted: () => void = () => {}) =>
  ReadModelEngine.beginInstallation([{ engine, owner: "planner", bundles: ["tickets"], source: revision }], {
    check() {},
    checkAdmitted,
  });
const size = async (engine: ReadModelEngine, binding: string) => {
  const selected = await engine.select({ binding, plan: "all" });
  return (await engine.project({ selection: selected.selection })).rows.length;
};

test("a candidate cannot admit before actual adoption and rollback preserves the old ready cache", async () => {
  const f = await modelFixture(values);
  let adopted = false;
  try {
    await (await f.prepare()).close();
    const installation = await begin(f.engine, () => {
      if (!adopted) throw new Error("Actual source is not internally adopted");
    });
    const candidate = await f.engine.prepareRevision(replacement, { parameters }, { admit: false });
    try {
      installation.ready([f.engine.installationCandidate(candidate.binding)]);
      expect(() => installation.admit()).toThrow("not internally adopted");
      adopted = true;
      await installation.admit().durable;
      installation.assertAdmitted();
      await installation.rollback().durable;
    } finally {
      await candidate.close();
      await installation.close();
    }
    const decoded = decodedBodies();
    try {
      const old = await f.prepare();
      expect(await size(f.engine, old.binding)).toBe(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
    expect(f.store.get("planner:000000")?.val.id).toBe("source");
  } finally {
    await f.close();
  }
});

test("an unresolved installation prevents even an explicit empty close from stopping the old cache", async () => {
  const f = await modelFixture(values);
  let reopened: ReadModelEngine | undefined;
  try {
    await (await f.prepare()).close();
    const installation = await begin(f.engine);
    try {
      f.engine.setBundles([]);
      await f.engine.close();
      reopened = new ReadModelEngine({ store: f.store, owner: "planner", bundles: [ticketModel] });
      const decoded = decodedBodies();
      try {
        const prepared = await reopened.prepare({ bundle: "tickets", parameters });
        expect(await size(reopened, prepared.binding)).toBe(1);
        expect(decoded.count()).toBe(0);
      } finally {
        decoded.close();
      }
    } finally {
      await installation.close();
    }
  } finally {
    await reopened?.close();
    await f.close();
  }
});

test("normal profile preparation cannot replace a head held by an installation", async () => {
  const f = await modelFixture(values);
  try {
    const prior = await f.prepare();
    const installation = await begin(f.engine);
    try {
      await expect(f.engine.prepare({ bundle: "tickets", parameters: { statuses: ["other"] } })).rejects.toMatchObject({
        code: "model_source_changed",
      });
      expect(await size(f.engine, prior.binding)).toBe(1);
    } finally {
      await installation.close();
    }
  } finally {
    await f.close();
  }
});

for (const phase of ["preparing", "ready", "heads_applied"] as const) {
  test(`cold reopen restores an unresolved ${phase} installation before cache retirement`, async () => {
    const f = await modelFixture(values);
    try {
      await (await f.prepare()).close();
      const installation = await begin(f.engine);
      if (phase !== "preparing") {
        const candidate = await f.engine.prepareRevision(replacement, { parameters }, { admit: false });
        installation.ready([f.engine.installationCandidate(candidate.binding)]);
        if (phase === "heads_applied") await installation.admit().durable;
        await candidate.close();
      }
      // An interrupted process does not run installation.close(). The real Store is closed and reopened.
      await f.reopen();
      const decoded = decodedBodies();
      try {
        const previous = await f.prepare();
        expect(await size(f.engine, previous.binding)).toBe(1);
        expect(decoded.count()).toBe(0);
      } finally {
        decoded.close();
      }
      expect(f.store.idx.db.query("SELECT owner FROM rm_installations LIMIT 1").get()).toBeNull();
    } finally {
      await f.close();
    }
  });
}

test("one SQL head failure rolls back every owner in the common Store", async () => {
  const f = await modelFixture(values);
  const otherDefinition = structuredClone(ticketModel);
  otherDefinition.models.tickets.kinds = ["other/ticket"];
  const other = new ReadModelEngine({ store: f.store, owner: "other", bundles: [otherDefinition] });
  try {
    const first = await f.prepare();
    const second = await other.prepare({ bundle: "tickets", parameters });
    const installation = await ReadModelEngine.beginInstallation(
      [
        { engine: f.engine, owner: "planner", bundles: ["tickets"], source: revision },
        { engine: other, owner: "other", bundles: ["tickets"], source: revision },
      ],
      { check() {}, checkAdmitted() {} },
    );
    const a = await f.engine.prepareRevision(replacement, { parameters }, { admit: false });
    const b = await other.prepareRevision({ ...otherDefinition, version: 2 }, { parameters }, { admit: false });
    try {
      installation.ready([f.engine.installationCandidate(a.binding), other.installationCandidate(b.binding)]);
      f.store.idx.db.exec(`CREATE TRIGGER stop_second_model_head BEFORE UPDATE ON rm_heads
        WHEN NEW.owner='other' BEGIN SELECT RAISE(FAIL,'owned head write failure'); END`);
      expect(() => installation.admit()).toThrow("owned head write failure");
      f.store.idx.db.exec("DROP TRIGGER stop_second_model_head");
      expect(await size(f.engine, first.binding)).toBe(1);
      expect(await size(other, second.binding)).toBe(0);
      let failure: unknown;
      try {
        installation.assertAdmitted();
      } catch (error) {
        failure = error;
      }
      expect(failure).toMatchObject({ code: "model_source_changed" });
      await installation.rollback().durable;
    } finally {
      f.store.idx.db.exec("DROP TRIGGER IF EXISTS stop_second_model_head");
      await a.close();
      await b.close();
      await installation.close();
    }
  } finally {
    await other.close();
    await f.close();
  }
});

test("a successful synchronous finish preserves live old bindings and the new cache across reopen", async () => {
  const f = await modelFixture(values);
  try {
    const previous = await f.prepare();
    const installation = await begin(f.engine);
    const candidate = await f.engine.prepareRevision(replacement, { parameters }, { admit: false });
    installation.ready([f.engine.installationCandidate(candidate.binding)]);
    await installation.admit().durable;
    installation.assertAdmitted();
    installation.finishPublished();
    f.engine.setBundles([replacement]);
    expect(await size(f.engine, previous.binding)).toBe(1);
    expect(await size(f.engine, candidate.binding)).toBe(1);
    await installation.close();
    await f.reopen();
    f.engine.setBundles([replacement]);
    const decoded = decodedBodies();
    try {
      const current = await f.engine.prepare({ bundle: "tickets", parameters });
      expect(await size(f.engine, current.binding)).toBe(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
  } finally {
    await f.close();
  }
});

test("mixed Store installations reject before changing either actual namespace", async () => {
  const a = await modelFixture(values);
  const b = await modelFixture(values);
  try {
    expect(() =>
      ReadModelEngine.beginInstallation(
        [
          { engine: a.engine, owner: "planner", bundles: ["tickets"], source: revision },
          { engine: b.engine, owner: "planner", bundles: ["tickets"], source: revision },
        ],
        { check() {}, checkAdmitted() {} },
      ),
    ).toThrow("one common Store");
    expect(a.store.idx.db.query("SELECT owner FROM rm_installations LIMIT 1").get()).toBeNull();
    expect(b.store.idx.db.query("SELECT owner FROM rm_installations LIMIT 1").get()).toBeNull();
  } finally {
    await a.close();
    await b.close();
  }
});

test("installation root protection uses the two owner-bound point indexes (bug class 6)", async () => {
  const f = await modelFixture(values);
  try {
    await (await f.prepare()).close();
    const installation = await begin(f.engine);
    try {
      const journal = f.engine.storage.installations;
      const context = journal.head("planner", "tickets")!;
      const query = f.store.idx.db.query.bind(f.store.idx.db);
      const spy = spyOn(f.store.idx.db, "query").mockImplementation(query);
      let sql: string | undefined;
      try {
        expect(journal.pinned("planner", context)).toBe(true);
        sql = spy.mock.calls.find(([sql]) => sql.includes("previous_context=?"))?.[0];
      } finally {
        spy.mockRestore();
      }
      expect(sql).toBeString();
      const plans = query(`EXPLAIN QUERY PLAN ${sql}`).all("planner", context, "planner", context) as {
        detail: string;
      }[];
      const details = plans.map((row) => row.detail).join("\n");
      expect(details).toContain("rm_installations_previous");
      expect(details).toContain("rm_installations_candidate");
      expect(details).not.toMatch(/SCAN rm_installations|USE TEMP B-TREE/);
    } finally {
      await installation.close();
    }
  } finally {
    await f.close();
  }
});

test("installing many new owners checks the whole catalog per batch, not per empty owner", async () => {
  const f = await modelFixture(values);
  const scopes = Array.from({ length: 24 }, (_, index) => {
    const owner = `extension${index}`;
    return { engine: new ReadModelEngine({ store: f.store, owner }), owner, bundles: [], source: revision };
  });
  let checks = 0;
  try {
    const installation = await ReadModelEngine.beginInstallation(scopes, {
      check() {
        checks++;
      },
      checkAdmitted() {},
    });
    try {
      expect(checks).toBeGreaterThanOrEqual(2);
      expect(checks).toBeLessThan(scopes.length);
    } finally {
      await installation.close();
    }
  } finally {
    for (const { engine } of scopes) await engine.close();
    await f.close();
  }
});
