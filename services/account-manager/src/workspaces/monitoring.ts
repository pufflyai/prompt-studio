import { z } from "zod";
import { failureSearch, monitoringFailures } from "./monitoring-failures";
import { expressions } from "./monitoring-queries";

const prefix = "/v1/workspaces/monitoring";
const paths = ["/health", "/metrics", "/failures"] as const;
export type MonitoringPath = (typeof paths)[number];
const deploymentHeader = "x-pstdio-monitoring-deployment";
const managerHeader = "x-pstdio-monitoring-manager-origin";
const environmentHeader = "x-monitoring-environment";
const deploymentId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const environmentName = z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/);
const health = z.object({
  status: z.literal("ok"),
  environment: environmentName,
  deployment: z.object({ id: deploymentId, managerOrigin: z.url() }),
  schemaVersion: z.literal(1),
  backends: z.object({ metrics: z.boolean(), logs: z.boolean(), alerts: z.boolean() }).optional(),
});

export interface WorkspaceMonitoringOptions {
  origin: string;
  readerToken: string;
  accounts: string[];
}

export function monitoringPath(method: string, pathname: string) {
  if (method === "GET") return paths.find((path) => pathname === `${prefix}${path}`);
}

const selection = z.object({ deployment: deploymentId, environment: environmentName });
const seconds = z.string().regex(/^\d{1,12}$/);
const instantQuery = z.strictObject({ view: z.string(), time: seconds.optional() });
const rangeQuery = z.strictObject({ view: z.string(), start: seconds, end: seconds, step: seconds });
const metricRequest = z.union([rangeQuery, instantQuery]);

function metricTarget(params: URLSearchParams, environment: string, origin: string) {
  const parsed = metricRequest.safeParse(Object.fromEntries(params));
  if (!parsed.success) return;
  const { view, ...bounds } = parsed.data;
  const step = "step" in bounds ? Number(bounds.step) : 60;
  const queries = expressions(environment, step);
  if (!Object.hasOwn(queries, view)) return;
  const route = "start" in bounds ? "/prometheus/api/v1/query_range" : "/prometheus/api/v1/query";
  if ("start" in bounds) {
    const duration = Number(bounds.end) - Number(bounds.start);
    if (step < 1 || duration < step || duration > 30 * 86400 || duration / step > 1200) return;
  }
  const target = new URL(route, origin);
  target.search = new URLSearchParams({ query: queries[view]!, ...bounds }).toString();
  return target;
}

function queryTarget(path: MonitoringPath, params: URLSearchParams, environment: string, origin: string) {
  if (path === "/metrics") return metricTarget(params, environment, origin);
  const search = failureSearch(params, environment);
  if (search) return new URL(`/loki/api/v1/query_range?${search}`, origin);
}

const noCache = { "cache-control": "no-store" };
const error = (status: number, message: string) => Response.json({ error: message }, { status, headers: noCache });
const unavailable = () => error(502, "Cloud monitoring query unavailable");

async function monitoringBody(response: Response, token: string) {
  if (!response.body) throw new Error("Missing monitoring response");
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 ** 2) throw new Error("Monitoring response exceeds its limit");
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const body: unknown = JSON.parse(text);
  const decoded = JSON.stringify(body);
  if (decoded.includes(token) || decoded.includes(JSON.stringify(token).slice(1, -1)))
    throw new Error("Unexpected monitoring response");
  return body;
}

async function monitoringHealth(response: Response, token: string, managerOrigin: string) {
  if (!response.ok) {
    await response.body?.cancel();
    return unavailable();
  }
  const body = health.safeParse(await monitoringBody(response, token));
  if (!body.success || body.data.deployment.managerOrigin !== managerOrigin) return unavailable();
  return Response.json(body.data, { headers: noCache });
}

export function createWorkspaceMonitoring(
  options: WorkspaceMonitoringOptions,
  managerOrigin: string,
  request: typeof fetch,
) {
  const accounts = new Set(options.accounts);
  const headers = { authorization: `Bearer ${options.readerToken}` };
  return async (accountId: string, path: MonitoringPath, search: string, signal: AbortSignal) => {
    if (!accounts.has(accountId)) return error(403, "Cloud monitoring is restricted to deployment operators");
    const fetchMonitoring = (target: URL, identityHeaders?: Record<string, string>) =>
      request(target, {
        headers: { ...headers, ...identityHeaders },
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      });

    try {
      if (path === "/health") {
        if (search) return error(400, "Invalid Cloud monitoring health request");
        const response = await fetchMonitoring(new URL("/health", options.origin));
        return await monitoringHealth(response, options.readerToken, managerOrigin);
      }

      const params = new URLSearchParams(search);
      const selected = selection.safeParse(Object.fromEntries(params));
      if (!selected.success) return error(400, "Cloud monitoring deployment identity required");
      const { deployment, environment } = selected.data;
      params.delete("deployment");
      params.delete("environment");
      const target = queryTarget(path, params, environment, options.origin);
      if (!target) return error(400, "Invalid Cloud monitoring request");
      const response = await fetchMonitoring(target, {
        [deploymentHeader]: deployment,
        [managerHeader]: managerOrigin,
      });
      if (
        !response.ok ||
        response.headers.get(deploymentHeader) !== deployment ||
        response.headers.get(managerHeader) !== managerOrigin ||
        response.headers.get(environmentHeader) !== environment
      ) {
        await response.body?.cancel();
        return unavailable();
      }
      const body = await monitoringBody(response, options.readerToken);
      return Response.json(path === "/failures" ? monitoringFailures(body) : body, { headers: noCache });
    } catch {
      return unavailable();
    }
  };
}
