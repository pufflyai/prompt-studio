import { Pool } from "pg";
import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { serviceToken } from "./auth-config";
import { createWorkspaceBudgetReader, workspacePolicyConfig } from "./workspaces/admission";
import { createWorkspaceGateway } from "./workspaces/gateway";
import { jobFamily } from "./workspaces/job-template";
import { workspaceJobs } from "./workspaces/jobs";
import { startPreviewRevocations } from "./workspaces/preview-revocation";

const address = z
  .url()
  .transform((value) => new URL(value))
  .refine(
    (value) =>
      ["http:", "https:"].includes(value.protocol) &&
      !value.username &&
      !value.password &&
      !value.search &&
      !value.hash,
  )
  .transform((url) => url.href.replace(/\/+$/, ""));
const publicOrigin = z
  .url()
  .transform((value) => new URL(value))
  .refine((url) => url.protocol === "https:" && !url.username && !url.password && url.href === `${url.origin}/`);
const config = z
  .object({
    WORKSPACES_ACCOUNT_MANAGER_ORIGIN: address,
    WORKSPACES_ACCOUNT_MANAGER_INTERNAL_ORIGIN: address.optional(),
    WORKSPACES_CONTROLLER_ORIGIN: address,
    WORKSPACES_CONTROLLER_OPERATOR_TOKEN: z.string().min(1),
    WORKSPACES_PREVIEW_SERVICE_TOKEN: serviceToken.optional(),
    WORKSPACES_PREVIEW_VIEW_ORIGIN: publicOrigin.optional(),
    WORKSPACES_ALLOW_LAUNCH: z.stringbool({ truthy: ["true"], falsy: ["false"] }).default(false),
    WORKSPACES_TEMPLATES: z
      .string()
      .transform((value) =>
        value
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)))
      .default([]),
    WORKSPACES_JOBS: z.string().optional(),
    WORKSPACES_BUDGET_READER_URL: z.string().min(1).optional(),
    WORKSPACE_MONTHLY_BUDGET_CENTS: z.string().optional(),
    WORKSPACE_JOB_RESERVATIONS: z.string().optional(),
    WORKSPACES_JOB_STORAGE: z.string().optional(),
    WORKSPACES_HOST: z.string().default("127.0.0.1"),
    WORKSPACES_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  })
  .refine(
    (value) => value.WORKSPACES_TEMPLATES.length > 0 || !!value.WORKSPACES_JOBS,
    "Configure workspace jobs or manual workspace templates.",
  )
  .parse(process.env);
const budgetReader =
  config.WORKSPACES_BUDGET_READER_URL &&
  new Pool({
    connectionString: config.WORKSPACES_BUDGET_READER_URL,
    max: 2,
    connectionTimeoutMillis: 2500,
    statement_timeout: 3500,
  });
if (budgetReader) budgetReader.on("error", () => {});

function configuredJobs() {
  if (!config.WORKSPACES_JOBS) return;
  try {
    const jobs = workspaceJobs({
      ...JSON.parse(config.WORKSPACES_JOB_STORAGE ?? ""),
      policy: JSON.parse(config.WORKSPACES_JOBS),
    });
    if (!budgetReader) return jobs;
    const templates = workspacePolicyConfig.shape.templates.parse(JSON.parse(config.WORKSPACE_JOB_RESERVATIONS ?? ""));
    const reservation = templates[jobFamily];
    if (!reservation) throw new Error("Missing workspace job reservation");
    const deployment = new URL(config.WORKSPACES_ACCOUNT_MANAGER_ORIGIN).hostname;
    const monthlyBudgetCents = workspacePolicyConfig.shape.monthlyBudgetCents.parse(
      config.WORKSPACE_MONTHLY_BUDGET_CENTS,
    );
    return {
      ...jobs,
      budgetBlock: createWorkspaceBudgetReader(
        budgetReader,
        { deployment, monthlyBudgetCents },
        jobFamily,
        reservation,
      ),
    };
  } catch {
    throw new Error("Invalid workspace job policy or storage configuration");
  }
}
const monitoringConfig = z.strictObject({
  origin: address.refine((value) => new URL(value).origin === value),
  readerToken: z.string().min(32).max(512),
  accounts: z.array(identitySchema).min(1),
});

async function loadMonitoring() {
  const file = Bun.file("/run/secrets/workspaces-monitoring/config.json");
  try {
    if (await file.exists()) return monitoringConfig.parse(await file.json());
  } catch {
    console.warn("Cloud monitoring configuration is invalid");
  }
}

const monitoring = await loadMonitoring();
const service = {
  managerOrigin: config.WORKSPACES_ACCOUNT_MANAGER_INTERNAL_ORIGIN ?? config.WORKSPACES_ACCOUNT_MANAGER_ORIGIN,
  previewServiceToken: config.WORKSPACES_PREVIEW_SERVICE_TOKEN,
  controller: {
    origin: config.WORKSPACES_CONTROLLER_ORIGIN,
    issuer: config.WORKSPACES_ACCOUNT_MANAGER_ORIGIN,
    operatorToken: config.WORKSPACES_CONTROLLER_OPERATOR_TOKEN,
    templates: config.WORKSPACES_TEMPLATES,
  },
};
const revocations = service.previewServiceToken && startPreviewRevocations(service);
const server = Bun.serve({
  hostname: config.WORKSPACES_HOST,
  port: config.WORKSPACES_PORT,
  maxRequestBodySize: 64 * 1024,
  idleTimeout: 50,
  fetch: createWorkspaceGateway({
    jobs: configuredJobs(),
    ...service,
    allowLaunch: config.WORKSPACES_ALLOW_LAUNCH,
    monitoring,
    preview: config.WORKSPACES_PREVIEW_VIEW_ORIGIN && {
      api: new URL(new URL(config.WORKSPACES_ACCOUNT_MANAGER_ORIGIN).origin),
      views: config.WORKSPACES_PREVIEW_VIEW_ORIGIN,
    },
  }),
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (revocations) clearInterval(revocations);
    void server.stop().then(() => {
      if (budgetReader) return budgetReader.end();
    });
  });
}
