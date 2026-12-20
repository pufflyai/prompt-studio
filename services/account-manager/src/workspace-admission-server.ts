import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { createWorkspaceAdmission, workspacePolicyConfig } from "./workspaces/admission";

const source = process.env.WORKSPACE_ADMISSION_CONFIG_FILE;
const connectionString = process.env.WORKSPACE_ADMISSION_DATABASE_URL;
const tokenFile = process.env.WORKSPACE_ADMISSION_TOKEN_FILE;
if (!source || !connectionString || !tokenFile)
  throw new Error("Workspace admission requires a config file, a token file and a PostgreSQL connection");
const policy = JSON.parse(readFileSync(source, "utf8"));
const config = workspacePolicyConfig.parse({
  ...policy,
  monthlyBudgetCents: process.env.WORKSPACE_MONTHLY_BUDGET_CENTS,
  templates: { ...policy.templates, ...JSON.parse(process.env.WORKSPACE_JOB_RESERVATIONS ?? "{}") },
  token: readFileSync(tokenFile, "utf8").trim(),
});
const pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 2500, statement_timeout: 3500 });
pool.on("error", () => {});
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 7185,
  maxRequestBodySize: 64 * 1024,
  fetch: createWorkspaceAdmission(pool, config),
});

const shutdown = async () => {
  await server.stop(true);
  await pool.end();
};
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
