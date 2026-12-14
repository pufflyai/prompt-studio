import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const environment = "production";
const directory = import.meta.dir;
const deploymentId = process.env.MONITORING_DEPLOYMENT_ID;
const managerOrigin = process.env.MONITORING_MANAGER_ORIGIN;
if (Boolean(deploymentId) !== Boolean(managerOrigin)) {
  throw new Error("Set MONITORING_DEPLOYMENT_ID and MONITORING_MANAGER_ORIGIN together.");
}
const deployment = deploymentId && managerOrigin ? { id: deploymentId, managerOrigin } : undefined;
if (deployment) {
  const manager = new URL(deployment.managerOrigin);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(deployment.id)) throw new Error("Invalid monitoring deployment ID.");
  if (
    manager.protocol !== "https:" ||
    manager.username ||
    manager.password ||
    manager.search ||
    manager.hash ||
    deployment.managerOrigin.endsWith("/")
  )
    throw new Error("Enter the HTTPS Accounts API base without a trailing slash.");
}
await mkdir(join(directory, "secrets"), { recursive: true, mode: 0o700 });
await mkdir(join(directory, "generated"), { recursive: true });
for (const [name, owner] of [
  ["prometheus", 65534],
  ["loki", 10001],
  ["alertmanager", 65534],
  ["caddy", 0],
  ["alloy", 0],
  ["checkpoint", 1000],
] as const) {
  const path = join(directory, "state", name);
  await mkdir(path, { recursive: true, mode: 0o700 });
  // On Linux an operator must chown these directories to the printed image UIDs before first start.
  console.log(`State directory ${name}: container uid ${owner}`);
}
const path = join(directory, "secrets/gateway.json");
type GatewayConfig = {
  readToken: string;
  metricsToken: string;
  logsToken: string;
  deployment?: { id: string; managerOrigin: string };
};
let credentials: GatewayConfig;
try {
  credentials = JSON.parse(await readFile(path, "utf8"));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT")
    throw new Error("Existing gateway configuration is unreadable");
  credentials = {
    readToken: crypto.randomUUID() + crypto.randomUUID(),
    metricsToken: crypto.randomUUID() + crypto.randomUUID(),
    logsToken: crypto.randomUUID() + crypto.randomUUID(),
  };
  await writeFile(
    path,
    JSON.stringify({
      environment,
      ...credentials,
      metricsOrigin: "http://prometheus:9090",
      logsOrigin: "http://loki:3100",
      alertsOrigin: "http://alertmanager:9093",
      ...(deployment && { deployment }),
    }),
    { mode: 0o600, flag: "wx" },
  );
}
if (
  deployment &&
  (credentials.deployment?.id !== deployment.id || credentials.deployment.managerOrigin !== deployment.managerOrigin)
) {
  const update = `${path}.${crypto.randomUUID()}.tmp`;
  const current = JSON.parse(await readFile(path, "utf8")) as GatewayConfig;
  await writeFile(update, JSON.stringify({ ...current, deployment }), { mode: 0o600, flag: "wx" });
  await rename(update, path);
}
await chmod(path, 0o600);
const rules = (await readFile(join(directory, "rules.yaml"), "utf8")).replaceAll("__ENVIRONMENT__", environment);
await writeFile(join(directory, "generated/rules.yaml"), rules);
await writeFile(
  join(directory, "secrets/connection.json"),
  JSON.stringify({
    name: `monitoring-${environment}`,
    baseUrl: process.env.MONITORING_QUERY_ORIGIN ?? "http://127.0.0.1:9460",
    bearerToken: credentials.readToken,
  }),
  { mode: 0o600 },
);
console.log("Wrote private connection files and rules. Configure receivers and verify mounts before starting.");
