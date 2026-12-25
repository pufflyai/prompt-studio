import { expect, spyOn, test } from "bun:test";
import { visibleJson } from "../store/document-storage";
import { outcome, outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";
import { modelValueSql } from "./sql";
import { modelHash } from "./values";

test("review windows and ticket-count groups use their actual bounded covering seeks (bug class 6)", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([
      { id: requestKey("a"), kind: "planner/review-request", value: request("a", "A") },
      { id: requestKey("b"), kind: "planner/review-request", value: request("b", "B") },
      { id: requestKey("c"), kind: "planner/review-request", value: request("c", "C") },
      { id: outcomeKey("b"), kind: "planner/review-outcome", value: outcome() },
    ]);
    const binding = await f.prepare();
    const statements = f.engine.storage.statements;
    const explain = statements.explain.bind(statements);
    const observed: { shape: string; sql: string; details: string[] }[] = [];
    let shape = "page";
    const plans = spyOn(statements, "explain").mockImplementation((sql, bindings) => {
      const actual = explain(sql, bindings);
      observed.push({ shape, sql, details: actual.map((row) => row.detail) });
      return actual;
    });
    const full = spyOn(f.store.idx, "get");
    try {
      const page = await f.engine.select({ binding: binding.binding, plan: "requestsPage" });
      const first = await f.engine.project({ selection: page.selection, limit: 1 });
      expect(first.rows.map((row) => row.fields.logical)).toEqual(["a"]);
      shape = "cursor";
      expect(
        (await f.engine.project({ selection: page.selection, after: first.after, limit: 1 })).rows[0].fields.logical,
      ).toBe("b");
      shape = "late";
      expect((await f.engine.project({ selection: page.selection, offset: 2, limit: 1 })).rows[0].fields.logical).toBe(
        "c",
      );
      shape = "pending";
      const pending = await f.engine.select({
        binding: binding.binding,
        plan: "pendingForTicket",
        args: { ticket: "B" },
      });
      expect((await f.engine.project({ selection: pending.selection })).rows).toEqual([]);
      shape = "counts";
      const counts = await f.engine.select({
        binding: binding.binding,
        plan: "countsForTickets",
        args: { tickets: ["C", "A"] },
      });
      const grouped = await f.engine.summarize({ selection: counts.selection, summary: "counts" });
      expect(grouped.count).toBe(2);
      expect(grouped.groups.map((group) => [group.values, group.count, group.metrics])).toEqual([
        [["A"], 1, { pending: 1, answered: 0 }],
        [["C"], 1, { pending: 1, answered: 0 }],
      ]);
      expect(full).toHaveBeenCalledTimes(0);
    } finally {
      plans.mockRestore();
      full.mockRestore();
    }
    for (const plan of observed) {
      expect(plan.details.join("\n")).not.toContain("USE TEMP B-TREE");
      expect(plan.details.join("\n")).not.toMatch(/\bitems\b/);
      expect(plan.details.join("\n")).toMatch(/(?:SEARCH|SCAN) rm_rows_.*USING.*INDEX/);
      console.info(JSON.stringify({ kind: "review-query-plan", ...plan }));
    }
    const countStreams = observed.filter((entry) => entry.shape === "counts" && entry.sql.includes(" AS g0"));
    expect(countStreams.length).toBeGreaterThan(0);
    expect(
      countStreams.every((entry) => entry.details.some((detail) => /SEARCH rm_rows_.*<expr>=\?/.test(detail))),
    ).toBe(true);
  } finally {
    await f.close();
  }
});

test("source selections preserve their original live lease and current source witness", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([
      { id: "planner:ticket/a", kind: "planner/ticket", value: { id: "T", position: "a", done: true } },
      { id: requestKey("a"), kind: "planner/review-request", value: request("a", "T") },
    ]);
    const sourceBinding = await f.prepare();
    const targetBinding = await f.prepare();
    const observed = observeRelationPlans(f.engine.storage.statements);
    const decoded = spyOn(f.store.idx, "get");
    try {
      const source = await f.engine.select({ binding: sourceBinding.binding, plan: "ticketSubset" });
      const selected = await f.engine.select({
        binding: targetBinding.binding,
        plan: "requestsForSelection",
        args: { ticketScope: source.selection },
        at: source.at,
      });
      expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.id)).toEqual([
        requestKey("a"),
      ]);
      expect(decoded).toHaveBeenCalledTimes(0);
      const queries = observed.found.filter(
        (entry) =>
          entry.sql.includes("EXISTS(SELECT 1 FROM rm_rows_") &&
          entry.sql.includes('$."h"."done"') &&
          entry.sql.includes(" AS f0"),
      );
      expect(queries.length).toBeGreaterThan(0);
      for (const entry of queries) {
        expect(entry.details.join("\n")).not.toContain("USE TEMP B-TREE");
        expect(entry.details.join("\n")).not.toMatch(/\bitems\b/);
        expect(entry.bindings).toContain(modelHash(true));
        const detail = entry.details.find((line) => /SEARCH r_0 USING (?:COVERING )?INDEX .*<expr>=\?/.test(line));
        expect(detail).toBeDefined();
        const indexName = detail!.match(/USING (?:COVERING )?INDEX (\w+)/)![1];
        const index = f.store.idx.db
          .query<{ sql: string }, [string]>("SELECT sql FROM sqlite_master WHERE type='index' AND name=?")
          .get(indexName)!;
        expect(index.sql.slice(index.sql.indexOf("(")).startsWith(`(${modelValueSql("h", "logical")},`)).toBe(true);
        console.info(JSON.stringify({ kind: "sealed-source-selection-plan", ...entry, indexSql: index.sql }));
      }
      await sourceBinding.close();
      await expect(f.engine.project({ selection: selected.selection })).rejects.toThrow("model_closed");
      const fresh = await f.engine.select({ binding: targetBinding.binding, plan: "ticketSubset" });
      await f.commit([
        { id: "planner:ticket/a", kind: "planner/ticket", value: { id: "T", position: "a", done: false } },
      ]);
      await expect(
        f.engine.select({
          binding: targetBinding.binding,
          plan: "requestsForSelection",
          args: { ticketScope: fresh.selection },
        }),
      ).rejects.toThrow("model_read_stale");
    } finally {
      observed.close();
      decoded.mockRestore();
    }
  } finally {
    await f.close();
  }
});

test("pair/condition frontiers and retired ownership pages execute indexed actual maintenance shapes (bug class 6)", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([
      { id: "planner:ticket/T", kind: "planner/ticket", value: { id: "T", position: "a", done: true } },
      { id: requestKey("a"), kind: "planner/review-request", value: request("R") },
      { id: requestKey("b"), kind: "planner/review-request", value: request("R") },
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() },
    ]);
    const previous = await f.prepare();
    const initial = await f.engine.select({ binding: previous.binding, plan: "tickets" });
    await f.engine.project({ selection: initial.selection });
    const plans = observeRelationPlans(f.engine.storage.statements);
    try {
      await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome({ confirmed: false }) }]);
      const current = await f.engine.select({ binding: previous.binding, plan: "tickets" });
      expect((await f.engine.project({ selection: current.selection })).rows[0].fields.reviewRequests).toBe(
        "requested",
      );
      f.engine.setBundles([{ ...structuredClone(reviewModel), version: 2 }]);
      const replacement = await f.prepare();
      await previous.close();
      const selected = await f.engine.select({ binding: replacement.binding, plan: "tickets" });
      expect((await f.engine.project({ selection: selected.selection })).rows[0].fields.reviewRequests).toBe(
        "requested",
      );
      await f.engine.collectValues();
      const frontier = plans.found.filter((entry) => entry.sql.includes("rm_related_work w JOIN"));
      const pages = plans.found.filter(
        (entry) => entry.sql.includes("rm_rows_") && /item>\? ORDER BY item LIMIT \?/.test(entry.sql),
      );
      const owners = plans.found.filter((entry) => entry.sql.includes("FROM rm_models WHERE owner=? AND id>?"));
      const canonical = plans.found.filter(
        (entry) => entry.sql === `SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE id=?`,
      );
      const conditions = plans.found.filter(
        (entry) =>
          entry.sql.startsWith("SELECT 1 FROM rm_rows_") &&
          entry.sql.endsWith("LIMIT 1") &&
          entry.sql.includes('$."h"."ticketId"'),
      );
      expect(conditions.length).toBeGreaterThan(0);
      const reverse = plans.found.filter(
        (entry) => entry.sql.includes("rm_rows_") && entry.sql.endsWith("ORDER BY item LIMIT 2"),
      );
      const targets = plans.found.filter(
        (entry) => entry.sql === "SELECT model,relation,target_field FROM rm_related WHERE target=?",
      );
      const retiring = plans.found.filter(
        (entry) => entry.sql === "SELECT relation,key FROM rm_related_work WHERE model=? ORDER BY relation,key LIMIT ?",
      );
      expect(reverse.length).toBeGreaterThan(0);
      expect(targets.length).toBeGreaterThan(0);
      expect(retiring.length).toBeGreaterThan(0);
      expect(frontier.length).toBeGreaterThan(0);
      expect(pages.length).toBeGreaterThan(0);
      expect(owners.length).toBeGreaterThan(0);
      expect(canonical.length).toBeGreaterThan(0);
      for (const entry of [
        ...frontier,
        ...pages,
        ...owners,
        ...canonical,
        ...reverse,
        ...targets,
        ...retiring,
        ...conditions,
      ]) {
        expect(entry.details.join("\n")).not.toContain("USE TEMP B-TREE");
        expect(entry.details.join("\n")).toContain("SEARCH");
        console.info(JSON.stringify({ kind: "review-maintenance-plan", ...entry }));
      }
      expect(
        conditions.every((entry) =>
          entry.details.some((detail) => /SEARCH rm_rows_.*<expr>=\? AND <expr>=\?/.test(detail)),
        ),
      ).toBe(true);
      expect(reverse.every((entry) => entry.details.some((detail) => /SEARCH rm_rows_.*<expr>=\?/.test(detail)))).toBe(
        true,
      );
      expect(
        targets.every((entry) => entry.details.some((detail) => detail.includes("rm_related_target (target=?)"))),
      ).toBe(true);
      expect(
        retiring.every((entry) =>
          entry.details.some((detail) => detail.includes("rm_related_work USING PRIMARY KEY (model=?)")),
        ),
      ).toBe(true);
      expect(
        frontier.every((entry) =>
          entry.details.some((detail) => /SEARCH w USING PRIMARY KEY \(model=\?\)/.test(detail)),
        ),
      ).toBe(true);
      expect(
        pages.every((entry) => entry.details.some((detail) => /SEARCH rm_rows_.*<expr>=\? AND item>\?/.test(detail))),
      ).toBe(true);
      expect(
        owners.every((entry) => entry.details.some((detail) => detail.includes("rm_models_owner (owner=? AND id>?)"))),
      ).toBe(true);
    } finally {
      plans.close();
    }
  } finally {
    await f.close();
  }
});
