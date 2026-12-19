import type { Snapshot } from "../src/relay/model";

const title = "Cloud Control returns all five production monitoring readings";

// Use the installed extension and current sign-in. Never echo command output, deployment IDs or logs.
function command(...args: string[]) {
  return Bun.spawnSync(["pst", "pstdio.cloud-control", ...args], { timeout: 60_000 });
}

function read(...args: string[]) {
  const result = command(...args);
  if (result.success) {
    try {
      return JSON.parse(result.stdout.toString());
    } catch {
      // Only report the command name.
    }
  }
  throw new Error(`Unavailable command: ${args[1]}`);
}

function verifyDeployment() {
  const result = Bun.spawnSync(["pst", "cloud-deployment"], { timeout: 15_000 });
  const expected = process.env.EXPECTED_MANAGER_ORIGIN;
  if (result.success && expected) {
    try {
      const current = JSON.parse(result.stdout.toString());
      if (current.managerOrigin === expected && current.activeManagerOrigin === expected) return;
    } catch {
      // The response can contain private deployment information.
    }
  }
  throw new Error("Sign in to the expected production deployment");
}

function verifyViewer() {
  const result = command("relay", "connection-check");
  if (result.success || !result.stderr.toString().includes("restricted to deployment operators")) {
    throw new Error("Expected an explicit operator access denial");
  }
  const counts = read("deployed", "monitoring-counts");
  const nodes = read("deployed", "monitoring-active-nodes", "--range", "hour");
  const cost = read("deployed", "monitoring-compute-cost");
  if (
    counts.extensions !== null ||
    counts.accounts !== null ||
    nodes.activeNodes !== null ||
    cost.monthlyUsd !== null ||
    cost.reason !== "monitoring-access"
  ) {
    throw new Error("An ordinary account must not receive metrics");
  }
  verifyDeployment();
  console.log("Ordinary account denied monitoring access");
}

function verifyResources(range: string, deployment: string) {
  const infrastructure: Snapshot = read("relay", "status", "--section", "Infrastructure", "--range", range);
  for (const id of ["cpu", "memory"]) {
    const chart = infrastructure.panels.find((item) => item.id === id);
    if (
      infrastructure.deployment?.id !== deployment ||
      !chart?.points.some((p) => p.time === infrastructure.end && p.value !== null && p.value >= 0)
    )
      throw new Error(`Missing current Relay ${id} reading`);
  }
}

function verifyRelay(range: string, deployment: string) {
  const snapshot: Snapshot = read("relay", "status", "--section", "Sync", "--range", range);
  const age = Date.now() / 1000 - snapshot.queriedAt;
  if (
    snapshot.connection !== "connected" ||
    snapshot.deployment?.id !== deployment ||
    snapshot.range !== range ||
    !(age >= 0 && age < 90)
  )
    throw new Error("Missing current Relay snapshot");

  const panel = (id: string) => snapshot.panels.find((item) => item.id === id);
  const ages: Record<string, number> = {};
  for (const [source, limit] of Object.entries({ relay: 120, collector: 120, observer: 1200, prober: 600 })) {
    const point = panel("ingestion")?.points.find((p) => p.series === source && p.time === snapshot.end);
    if (!point || point.value === null || !(point.value >= 0 && point.value < limit)) {
      throw new Error(`Missing or stale ${source} observation`);
    }
    ages[source] = Math.round(point.value);
  }
  for (const id of ["live", "latency", "errors"]) {
    const chart = panel(id);
    // A successful error query can have no series when no failures were recorded.
    if (!chart || chart.error || (id !== "errors" && !chart.points.some((p) => Number.isFinite(p.value)))) {
      throw new Error(`Unavailable Relay chart: ${id}`);
    }
  }
  verifyResources(range, deployment);
  if (!snapshot.health.some((item) => item.state !== "Unknown")) throw new Error("Missing Relay health history");
  for (const id of [
    "http",
    "dns_tls",
    "access",
    "sync",
    "blobs",
    "live",
    "failures",
    "storage",
    "cleanup",
    "database",
    "monitoring",
  ]) {
    const check = snapshot.checks.find((item) => item.id === id);
    if (!check?.observedAt || !["ok", "warning", "critical"].includes(check.state)) {
      throw new Error(`Missing Relay check: ${id}`);
    }
  }
  console.log({ range, ages, checks: snapshot.checks.map(({ id, state, observedAt }) => ({ id, state, observedAt })) });
}

function compare(name: string, value: number, tolerance = 0) {
  const expected = process.env[name]?.trim();
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    !expected ||
    !Number.isFinite(Number(expected)) ||
    Math.abs(Number(expected) - value) > tolerance
  )
    throw new Error(`Missing or mismatched ${name}`);
}

function verifyOperator() {
  const connection = read("relay", "connection-check");
  if (
    connection.status !== "connected" ||
    connection.environment !== "production" ||
    connection.deployment?.managerOrigin !== process.env.EXPECTED_MANAGER_ORIGIN ||
    !connection.deployment?.id
  ) {
    throw new Error("Select the expected production deployment");
  }
  for (const [range, relayRange] of [
    ["hour", "1h"],
    ["week", "7d"],
  ] as const) {
    const { activeNodes } = read("deployed", "monitoring-active-nodes", "--range", range);
    const { extensions, accounts } = read("deployed", "monitoring-counts");
    const { monthlyUsd, instances, unpricedInstances } = read("deployed", "monitoring-compute-cost");
    console.log({ range, activeNodes, extensions, accounts, monthlyUsd, instances, unpricedInstances });
    compare("EXPECTED_READY_NODES", activeNodes);
    compare("EXPECTED_EXTENSIONS", extensions);
    compare("EXPECTED_ACCOUNTS", accounts);
    compare("EXPECTED_INSTANCES", instances);
    if (unpricedInstances !== 0) throw new Error("Incomplete price coverage");
    compare("EXPECTED_MONTHLY_USD", monthlyUsd, 0.005);
    verifyRelay(relayRange, connection.deployment.id);
  }
  verifyDeployment();
  console.log(`PASS — ${title}`);
}

console.log(new Date().toISOString(), title);
try {
  verifyDeployment();
  if (Bun.argv[2] === "--viewer") verifyViewer();
  else verifyOperator();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Monitoring check failed");
  process.exitCode = 1;
}
