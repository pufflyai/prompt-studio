import { createHash, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { createLogger } from "pstdio-logging";
import { z } from "zod";

export const workspacePolicyConfig = z.strictObject({
  monthlyBudgetCents: z
    .string()
    .regex(/^[0-9]+$/)
    .transform(Number)
    .pipe(z.int32().positive()),
  deployment: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  token: z.string().regex(/^\S{24,512}$/),
  namespace: z.string().regex(/^[a-z0-9-]{1,63}$/),
  templates: z.record(
    z.string().min(1).max(128),
    z.strictObject({
      // Includes the maximum allowed runtime, placement, boot and node scale-down grace.
      minutes: z.number().int().min(1).max(1440),
      // Conservative full reservation, inclusive of the template's billable variable costs.
      cents: z.number().int().min(1).max(20000),
    }),
  ),
});

type PolicyConfig = z.infer<typeof workspacePolicyConfig>;
type BudgetConfig = Pick<PolicyConfig, "deployment" | "monthlyBudgetCents">;

const launch = z.object({
  workspace_id: z.uuid(),
  principal_id: z.uuid(),
  template_name: z.string().min(1).max(128),
});
const reconcile = launch.extend({
  state: z.string(),
  launch_attempts: z.number().int().nonnegative(),
  provider_kind: z.string().nullable(),
  provider_ref: z
    .object({
      id: z.string(),
      namespace: z.string(),
      poolRuntimeId: z.string().min(1).optional(),
      terminationEvidence: z
        .object({
          job: z
            .object({
              metadata: z.object({
                uid: z.string().min(1),
                name: z.string().min(1).optional(),
                namespace: z.string().min(1).optional(),
                labels: z.record(z.string(), z.string()).optional(),
              }),
            })
            .optional(),
          neverAdmitted: z.object({ inputUid: z.string().min(1) }).optional(),
        })
        .optional(),
    })
    .nullable(),
});
const terminal = new Set(["canceled", "expired", "failed", "preserved", "succeeded"]);

const hash = (value: string) => createHash("sha256").update(value).digest();
const capacity = () => Response.json({ allowed: false, reason: "active-capacity", scope: "global" }, { status: 403 });
const denied = () => Response.json({ allowed: false }, { status: 403 });
const accepted = (workspace_id: string) => Response.json({ allowed: true, workspace_id });
const schema = "pstdio_workspace_budget";

type Reservation = { principal_id: string; template_name: string; released_at: Date | null; expired: boolean };

export function workspaceBudgetMonths(start: Date, minutes: number) {
  const beginning = start.toISOString().slice(0, 7);
  const end = new Date(start.getTime() + minutes * 60_000).toISOString().slice(0, 7);
  return beginning === end ? [`${beginning}-01`] : [`${beginning}-01`, `${end}-01`];
}

type JobReservation = PolicyConfig["templates"][string];
export type BudgetBlock = "overdue" | "unfunded" | "exhausted";

async function reserveTransaction(pool: Pool, work: (client: PoolClient) => Promise<Response>) {
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query("BEGIN");
    // Hosted DOKS deployments share a database and must serialize admission.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [schema]);
    const decision = await work(client);
    await client.query("COMMIT");
    committed = true;
    return decision;
  } finally {
    try {
      if (!committed) await client.query("ROLLBACK");
      client.release();
    } catch {
      client.release(true);
    }
  }
}

function hasTerminationProof(request: z.infer<typeof reconcile>, namespace: string) {
  const { state, launch_attempts, provider_kind, provider_ref } = request;
  if (!terminal.has(state)) return false;
  if (!provider_ref) return launch_attempts === 0;
  if (provider_kind !== "kubernetes" || provider_ref.namespace !== namespace) return false;
  const evidence = provider_ref.terminationEvidence;
  if (evidence?.neverAdmitted) return true;
  const job = evidence?.job?.metadata;
  if (!job) return false;
  if (job.name !== undefined) return job.name === provider_ref.id;
  // PocketCoder can retain a reduced Job receipt after deleting the Job.
  return (
    job.namespace === namespace &&
    (job.labels?.["pocketcoder.workspace"] === request.workspace_id ||
      (provider_ref.poolRuntimeId !== undefined &&
        job.labels?.["pocketcoder.pool-runtime"] === provider_ref.poolRuntimeId))
  );
}

const logger = createLogger({
  service: "manager",
  component: "workspace-admission",
  level: "warn",
  targets: [{ type: "stdout" }],
});

type BudgetMonth = { month: string; remaining: number | null };

type BudgetWarning = {
  event: "workspace.budget_unfunded" | "workspace.budget_exhausted";
  deployment: string;
  template: string;
  month: string;
  remainingCents: number | null;
  requiredCents: number;
};

type Warn = (warning: BudgetWarning) => void;

function createBudgetCheck(
  { deployment, monthlyBudgetCents }: BudgetConfig,
  warn: Warn = (warning) => logger.warn(warning, "Monthly budget blocked workspace admission"),
) {
  // The controller retries queued launches. Keep one warning timestamp per configured template.
  const lastWarning = new Map<string, { event: string; month: string; at: number }>();
  return async (
    client: Pool | PoolClient,
    required: string[],
    template: string,
    requiredCents: number,
  ): Promise<BudgetBlock | undefined> => {
    const { rows: months } = await client.query<BudgetMonth>(
      `WITH required AS (SELECT unnest($1::date[]) AS month)
         SELECT required.month::text, ($2::int - funded.fixed_cents - coalesce(sum(charge.cents), 0))::int AS remaining
         FROM required LEFT JOIN ${schema}.months funded ON funded.month = required.month
         LEFT JOIN ${schema}.charges charge ON charge.month = required.month
         GROUP BY required.month, funded.fixed_cents ORDER BY required.month`,
      [required, monthlyBudgetCents],
    );
    if (!months.length) return "unfunded";
    const blocked = months.find(({ remaining }) => remaining === null || remaining < requiredCents);
    if (!blocked) return;
    const { month, remaining } = blocked;
    const event = remaining === null ? "workspace.budget_unfunded" : "workspace.budget_exhausted";
    const last = lastWarning.get(template);
    const now = performance.now();
    if (!last || last.event !== event || last.month !== month || now - last.at >= 60_000) {
      lastWarning.set(template, { event, month, at: now });
      warn({ event, deployment, template, month, remainingCents: remaining, requiredCents });
    }
    return remaining === null ? "unfunded" : "exhausted";
  };
}

// A read-only hint for new jobs. Temporary slot contention belongs in the
// controller queue. Only the locked transaction below can authorize a launch.
export function createWorkspaceBudgetReader(
  pool: Pool,
  config: BudgetConfig,
  template: string,
  reservation: JobReservation,
  warn?: Warn,
) {
  const checkBudget = createBudgetCheck(config, warn);
  return async () => {
    const { rows } = await pool.query<{ at: string; overdue: boolean }>(`
    SELECT statement_timestamp()::text AS at, EXISTS (
      SELECT 1 FROM ${schema}.reservations
      WHERE released_at IS NULL AND reserved_until <= statement_timestamp()
    ) AS overdue`);
    if (rows[0]!.overdue) return "overdue" as const;
    return checkBudget(
      pool,
      workspaceBudgetMonths(new Date(rows[0]!.at), reservation.minutes),
      template,
      reservation.cents,
    );
  };
}

export function createWorkspaceAdmission(pool: Pool, config: PolicyConfig, warn?: Warn) {
  const credential = hash(`Bearer ${config.token}`);
  const { deployment, namespace } = config;
  const checkBudget = createBudgetCheck(config, warn);

  async function reserve(input: z.infer<typeof launch>) {
    const { workspace_id, principal_id, template_name } = input;
    if (!Object.hasOwn(config.templates, template_name)) return denied();
    const { minutes, cents } = config.templates[template_name]!;
    return reserveTransaction(pool, async (client) => {
      // Keep PostgreSQL precision when comparing reservation deadlines; Date truncates microseconds.
      const { rows: clock } = await client.query<{ at: string }>("SELECT clock_timestamp()::text AS at");
      const at = clock[0]!.at;
      const { rows: active } = await client.query<{ active: number; overdue: boolean }>(
        `SELECT count(*) FILTER (WHERE deployment = $1)::int AS active,
                coalesce(bool_or(reserved_until <= $2::timestamptz), false) AS overdue
         FROM ${schema}.reservations WHERE released_at IS NULL`,
        [deployment, at],
      );
      if (!active[0] || active[0].overdue) return denied();
      const { rows: prior } = await client.query<Reservation>(
        `SELECT principal_id, template_name, released_at, reserved_until <= $3::timestamptz AS expired
         FROM ${schema}.reservations WHERE deployment = $1 AND workspace_id = $2`,
        [deployment, workspace_id, at],
      );
      const existing = prior[0];
      if (existing) {
        const same = existing.principal_id === principal_id && existing.template_name === template_name;
        return same && !existing.released_at && !existing.expired ? accepted(workspace_id) : denied();
      }
      // Reserve the entire amount in every touched UTC month. Retain the charge after releasing the slot.
      const months = workspaceBudgetMonths(new Date(at), minutes);
      if (await checkBudget(client, months, template_name, cents)) return denied();
      if (active[0].active >= 12) return capacity();
      await client.query(
        `INSERT INTO ${schema}.reservations (deployment, workspace_id, principal_id, template_name, reserved_until)
         VALUES ($1, $2, $3, $4, $6::timestamptz + $5::int * interval '1 minute')`,
        [deployment, workspace_id, principal_id, template_name, minutes, at],
      );
      await client.query(
        `INSERT INTO ${schema}.charges (deployment, workspace_id, month, cents)
         SELECT $1, $2, month, $3 FROM unnest($4::date[]) AS month`,
        [deployment, workspace_id, cents, months],
      );
      return accepted(workspace_id);
    });
  }

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (
      url.search ||
      request.method !== "POST" ||
      !["/policy", "/policy/pending", "/policy/reconcile"].includes(url.pathname)
    )
      return new Response(null, { status: 404 });
    if (!timingSafeEqual(hash(request.headers.get("authorization") ?? ""), credential))
      return new Response(null, { status: 401 });
    try {
      if (url.pathname === "/policy/pending") {
        const { rows } = await pool.query<{ workspace_id: string }>(
          `SELECT workspace_id FROM ${schema}.reservations WHERE deployment = $1 AND released_at IS NULL`,
          [deployment],
        );
        return Response.json({ workspace_ids: rows.map(({ workspace_id }) => workspace_id) });
      }
      const body = await request.json().catch(() => undefined);
      if (url.pathname === "/policy") {
        const input = launch.safeParse(body);
        return input.success ? await reserve(input.data) : new Response(null, { status: 400 });
      }
      const input = reconcile.safeParse(body);
      if (!input.success) return new Response(null, { status: 400 });
      const { workspace_id } = input.data;
      if (!hasTerminationProof(input.data, namespace)) return Response.json({ workspace_id, released: false });
      const { rowCount } = await pool.query(
        `UPDATE ${schema}.reservations SET released_at = coalesce(released_at, now())
         WHERE deployment = $1 AND workspace_id = $2 AND principal_id = $3 AND template_name = $4`,
        [deployment, workspace_id, input.data.principal_id, input.data.template_name],
      );
      return Response.json({ workspace_id, released: rowCount === 1 });
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}
