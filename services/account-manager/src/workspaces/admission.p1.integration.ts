import { afterAll, beforeAll, expect, test } from "bun:test";
import { Pool } from "pg";
import { createAuthorityFixture } from "../authority.fixture";
import * as implementation from "../index";
import { createWorkspaceAdmission, workspaceBudgetMonths } from "./admission";

const fixture = createAuthorityFixture(implementation);
const pool = new Pool({ connectionString: fixture.databaseUrl, max: 5 });

beforeAll(async () => {
  await fixture.initialize();
  await pool.query(await Bun.file(new URL("../../../../infra/helm/workspace-budget.sql", import.meta.url)).text());
});
afterAll(async () => {
  await pool.end();
  await fixture.close();
});

test("a workspace that crosses the UTC month boundary reserves its full cost in both months", () => {
  const start = new Date("2026-12-31T23:59:30Z");
  expect(workspaceBudgetMonths(start, 2)).toEqual(["2026-12-01", "2027-01-01"]);
  expect(workspaceBudgetMonths(new Date("2027-01-01T00:01:00Z"), 2)).toEqual(["2027-01-01"]);
});

test("independent deployment controllers share the same effective monthly budget", async () => {
  const token = "local-budget-policy-test-token";
  const config = { namespace: "workspace-pods", token, templates: { test: { cents: 100, minutes: 120 } } };
  const endpoints = ["staging", "production"].map((deployment) =>
    createWorkspaceAdmission(pool, { ...config, deployment }),
  );
  const request = (target: number, path: string, body: unknown) =>
    endpoints[target]!(
      new Request(`http://localhost/policy${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
    );
  const launch = () => ({
    workspace_id: crypto.randomUUID(),
    principal_id: crypto.randomUUID(),
    template_name: "test",
  });
  const monthly = workspaceBudgetMonths(new Date(), 120);
  expect((await request(0, "", launch())).status).toBe(403);
  await pool.query("INSERT INTO pstdio_workspace_budget.months SELECT month, 19700 FROM unnest($1::date[]) AS month", [
    monthly,
  ]);
  const flights = Array.from({ length: 5 }, (_, i) => ({ target: i % 2, input: launch() }));
  const decisions = await Promise.all(flights.map(({ target, input }) => request(target, "", input)));
  expect(decisions.map(({ status }) => status).sort()).toEqual([200, 200, 200, 403, 403]);
  const replay = flights[decisions.findIndex(({ status }) => status === 200)]!;
  expect((await request(replay.target, "", replay.input)).status).toBe(200);
  const termination = {
    ...replay.input,
    state: "canceled",
    launch_attempts: 1,
    provider_kind: "kubernetes",
    provider_ref: null,
  };
  expect(await (await request(replay.target, "/reconcile", termination)).json()).toMatchObject({ released: false });
  expect(
    await (await request(replay.target, "/reconcile", { ...termination, launch_attempts: 0 })).json(),
  ).toMatchObject({
    released: true,
  });
  expect((await request(1, "", launch())).status).toBe(403);

  await pool.query("UPDATE pstdio_workspace_budget.months SET fixed_cents = 0");
  await Promise.all(Array.from({ length: 15 }, () => request(0, "", launch())));
  const active = await pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM pstdio_workspace_budget.reservations WHERE deployment = 'staging' AND released_at IS NULL",
  );
  expect(active.rows[0]?.count).toBe(12);
  expect((await request(1, "", launch())).status).toBe(200);
  await pool.query("UPDATE pstdio_workspace_budget.reservations SET reserved_until = now() WHERE released_at IS NULL");
  expect((await request(1, "", launch())).status).toBe(403);
});
