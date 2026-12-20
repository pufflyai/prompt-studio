import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { Pool } from "pg";
import { createAuthorityFixture } from "../authority.fixture";
import * as implementation from "../index";
import { createWorkspaceAdmission, createWorkspaceBudgetReader, workspaceBudgetMonths } from "./admission";

const fixture = createAuthorityFixture(implementation);
const admin = new Pool({ connectionString: process.env.MANAGER_TEST_ADMIN_URL });
const owner = new Pool({ connectionString: fixture.databaseUrl });
const role = `workspace_policy_${crypto.randomUUID().replaceAll("-", "")}`;
const runtime = new URL(fixture.databaseUrl);
runtime.username = role;
runtime.password = `${role}-fixture`;
const pool = new Pool({ connectionString: runtime.href, max: 5 });
const readerRole = `reader_${role}`;
const readerUrl = new URL(runtime);
readerUrl.username = readerRole;
const reader = new Pool({ connectionString: readerUrl.href });

beforeAll(async () => {
  await fixture.initialize();
  await owner.query(await Bun.file(new URL("../../../../infra/helm/workspace-budget.sql", import.meta.url)).text());
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${runtime.password}'`);
  await admin.query(`GRANT CONNECT ON DATABASE ${runtime.pathname.slice(1)} TO ${role}`);
  await admin.query(`CREATE ROLE ${readerRole} LOGIN PASSWORD '${runtime.password}'`);
  await admin.query(`GRANT CONNECT ON DATABASE ${runtime.pathname.slice(1)} TO ${readerRole}`);
  await owner.query(`
    GRANT USAGE ON SCHEMA pstdio_workspace_budget TO ${readerRole};
    GRANT SELECT (reserved_until, released_at) ON pstdio_workspace_budget.reservations TO ${readerRole};
    GRANT SELECT (month, fixed_cents) ON pstdio_workspace_budget.months TO ${readerRole};
    GRANT SELECT (month, cents) ON pstdio_workspace_budget.charges TO ${readerRole};
    GRANT USAGE ON SCHEMA pstdio_workspace_budget TO ${role};
    GRANT SELECT ON ALL TABLES IN SCHEMA pstdio_workspace_budget TO ${role};
    GRANT INSERT ON pstdio_workspace_budget.reservations, pstdio_workspace_budget.charges TO ${role};
    GRANT UPDATE (released_at) ON pstdio_workspace_budget.reservations TO ${role};
  `);
});
afterAll(async () => {
  await reader.end();
  await pool.end();
  await owner.end();
  await admin.end();
  await fixture.close();
});

test("a workspace that crosses the UTC month boundary reserves its full cost in both months", () => {
  const start = new Date("2026-12-31T23:59:30Z");
  expect(workspaceBudgetMonths(start, 2)).toEqual(["2026-12-01", "2027-01-01"]);
  expect(workspaceBudgetMonths(new Date("2027-01-01T00:01:00Z"), 2)).toEqual(["2027-01-01"]);
});

test("independent deployment controllers share the same effective monthly budget", async () => {
  const token = "local-budget-policy-test-token";
  const config = {
    monthlyBudgetCents: 4320,
    namespace: "workspace-pods",
    token,
    templates: { test: { cents: 100, minutes: 120 }, large: { cents: 1000, minutes: 120 } },
  };
  const warnings: unknown[] = [];
  const endpoints = ["staging", "production", "other"].map((deployment) =>
    createWorkspaceAdmission(pool, { ...config, deployment }, (event) => warnings.push(event)),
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
  const notices: unknown[] = [];
  const preflight = createWorkspaceBudgetReader(
    reader,
    { deployment: "gateway", monthlyBudgetCents: config.monthlyBudgetCents },
    "test",
    config.templates.test,
    (event) => notices.push(event),
  );
  expect(await preflight()).toBe("unfunded");
  expect((await request(0, "", launch())).status).toBe(403);
  expect(warnings).toContainEqual({
    event: "workspace.budget_unfunded",
    deployment: "staging",
    template: "test",
    month: monthly[0],
    remainingCents: null,
    requiredCents: 100,
  });
  await owner.query("INSERT INTO pstdio_workspace_budget.months SELECT month, 2000 FROM unnest($1::date[]) AS month", [
    monthly,
  ]);
  // Leave 320 cents after fixed costs and prior reservations.
  for (let i = 0; i < 2; i++) {
    expect((await request(2, "", { ...launch(), template_name: "large" })).status).toBe(200);
  }
  using clock = spyOn(performance, "now").mockReturnValue(0);
  expect(await preflight()).toBeUndefined();
  const flights = Array.from({ length: 5 }, (_, i) => ({ target: i % 2, input: launch() }));
  const decisions = await Promise.all(flights.map(({ target, input }) => request(target, "", input)));
  expect(decisions.map(({ status }) => status).sort()).toEqual([200, 200, 200, 403, 403]);
  expect(await preflight()).toBe("exhausted");
  expect(await preflight()).toBe("exhausted");
  expect(notices).toMatchObject([
    { event: "workspace.budget_unfunded", deployment: "gateway" },
    { event: "workspace.budget_exhausted", deployment: "gateway", remainingCents: 20, requiredCents: 100 },
  ]);
  expect(await (await request(0, "", launch())).json()).toEqual({ allowed: false });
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
  const refusal = await request(1, "", launch());
  expect(refusal.status).toBe(403);
  expect(await refusal.json()).toEqual({ allowed: false });
  expect(warnings).toContainEqual({
    event: "workspace.budget_exhausted",
    deployment: "production",
    template: "test",
    month: monthly[0],
    remainingCents: 20,
    requiredCents: 100,
  });
  const count = warnings.length;
  expect((await request(1, "", launch())).status).toBe(403);
  expect(warnings).toHaveLength(count);
  clock.mockReturnValue(60_000);
  expect((await request(1, "", launch())).status).toBe(403);
  expect(warnings).toHaveLength(count + 1);

  // The three small launches have charged another 300 cents. Exactly 100 more must fit.
  await owner.query("UPDATE pstdio_workspace_budget.months SET fixed_cents = 1920");
  expect(await preflight()).toBeUndefined();
  expect((await request(1, "", launch())).status).toBe(200);
  expect((await request(1, "", launch())).status).toBe(403);

  await owner.query("UPDATE pstdio_workspace_budget.months SET fixed_cents = 0");
  await Promise.all(Array.from({ length: 15 }, () => request(0, "", launch())));
  const active = await pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM pstdio_workspace_budget.reservations WHERE deployment = 'staging' AND released_at IS NULL",
  );
  expect(active.rows[0]?.count).toBe(12);
  expect(await preflight()).toBeUndefined();
  expect(await (await request(0, "", launch())).json()).toEqual({
    allowed: false,
    reason: "active-capacity",
    scope: "global",
  });
  await owner.query("UPDATE pstdio_workspace_budget.months SET fixed_cents = 2000");
  expect(await (await request(0, "", launch())).json()).toEqual({ allowed: false });
  await owner.query("UPDATE pstdio_workspace_budget.months SET fixed_cents = 0");
  const newProduction = launch();
  expect((await request(1, "", newProduction)).status).toBe(200);
  const reducedReceipt = {
    ...newProduction,
    state: "canceled",
    launch_attempts: 1,
    provider_kind: "kubernetes",
    provider_ref: {
      id: `pocketcoder-ws-${newProduction.workspace_id}`,
      namespace: "workspace-pods",
      terminationEvidence: {
        job: {
          metadata: {
            uid: crypto.randomUUID(),
            namespace: "workspace-pods",
            labels: { "pocketcoder.workspace": crypto.randomUUID() },
          },
        },
      },
    },
  };
  expect(await (await request(1, "/reconcile", reducedReceipt)).json()).toMatchObject({ released: false });
  reducedReceipt.provider_ref.terminationEvidence.job.metadata.labels["pocketcoder.workspace"] =
    newProduction.workspace_id;
  expect(await (await request(1, "/reconcile", reducedReceipt)).json()).toMatchObject({ released: true });
  const warmWorkspace = launch();
  expect((await request(1, "", warmWorkspace)).status).toBe(200);
  const poolRuntimeId = crypto.randomUUID();
  const warmReceipt = {
    ...reducedReceipt,
    ...warmWorkspace,
    provider_ref: {
      ...reducedReceipt.provider_ref,
      poolRuntimeId,
      terminationEvidence: {
        job: {
          metadata: {
            uid: crypto.randomUUID(),
            namespace: "workspace-pods",
            labels: { "pocketcoder.pool-runtime": poolRuntimeId },
          },
        },
      },
    },
  };
  expect(await (await request(1, "/reconcile", warmReceipt)).json()).toMatchObject({ released: true });
  const overdueProduction = launch();
  expect((await request(1, "", overdueProduction)).status).toBe(200);
  await owner.query(
    "UPDATE pstdio_workspace_budget.reservations SET reserved_until = now() WHERE deployment = 'staging' AND released_at IS NULL",
  );
  expect(await preflight()).toBe("overdue");
  expect((await request(1, "", launch())).status).toBe(403);
  expect((await request(1, "", overdueProduction)).status).toBe(403);
});
