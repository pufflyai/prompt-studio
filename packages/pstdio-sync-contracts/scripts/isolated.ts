import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { bunRunIdentity, junitCases } from "../../../scripts/ci/bun-test-evidence";
import { assertStableQuarantineExclusions, verifyQuarantineReport } from "../../../scripts/ci/quarantine-reports";
import { assertNoQuarantineRetries } from "../../../scripts/ci/quarantine-retries";
import { matchesPlatform, quarantineRegistry } from "../../../scripts/ci/test-quarantine";
import { conformanceFiles } from "./conformance-files";

const root = resolve(import.meta.dir, "../../..");
const dir = await mkdtemp(join(tmpdir(), "sync-contracts-compose-"));
const file = join(dir, "compose.json");
const project = `sync-contracts-${crypto.randomUUID()}`;
const manifest = process.env.PSTDIO_LOCAL_REVIEW_COMPOSE_MANIFEST;
const requested = process.argv.slice(2);
const targets = (requested.length ? requested : ["src"]).map(
  (path) => `/repo/${relative(root, resolve(path)).replaceAll("\\", "/")}`,
);
const evidence = process.env.BUN_TEST_EVIDENCE_FILE;
const reports = evidence ? join(dirname(evidence), "conformance") : undefined;
if (reports) {
  rmSync(evidence!, { force: true });
  rmSync(reports, { recursive: true, force: true });
  mkdirSync(reports, { recursive: true });
}
const selectedFiles = conformanceFiles(
  requested.length ? requested : ["src"],
  (process.env.TEST_PRIORITIES ?? "P1").split(","),
);
if (process.env.E2E_TEST_LANE === "quarantine")
  for (const file of selectedFiles) assertNoQuarantineRetries(readFileSync(file, "utf8"), []);
const config = {
  services: {
    database: {
      image: "postgres:16-alpine",
      environment: { POSTGRES_DB: "conformance", POSTGRES_USER: "test", POSTGRES_PASSWORD: "isolated-test-only" },
      healthcheck: {
        test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U test -d conformance"],
        interval: "1s",
        timeout: "1s",
        retries: 20,
      },
    },
    objects: {
      image: "rustfs/rustfs:1.0.1",
      environment: {
        RUSTFS_ACCESS_KEY: "conformance-access",
        RUSTFS_SECRET_KEY: "conformance-secret-only",
        RUSTFS_CONSOLE_ENABLE: "false",
      },
      command: ["/data"],
      volumes: ["objects:/data"],
    },
    tester: {
      image: "oven/bun:1.4.4",
      working_dir: "/repo/packages/pstdio-sync-contracts",
      volumes: [`${root}:/repo:ro`, ...(reports ? [`${reports}:/evidence`] : [])],
      environment: {
        SYNC_TEST_DATABASE_URL: "postgres://test:isolated-test-only@database:5432/conformance",
        SYNC_TEST_OBJECT_ENDPOINT: "http://objects:9000",
        TEST_PRIORITIES: process.env.TEST_PRIORITIES ?? "P1",
        CI_PRIORITY: process.env.CI_PRIORITY ?? "P1",
        E2E_TEST_LANE: process.env.E2E_TEST_LANE ?? "stable",
        SYNC_TEST_SELECTION_PLATFORM: process.platform,
        SYNC_TEST_SELECTION_ARCH: process.arch,
        ...(reports ? { SYNC_TEST_REPORT_DIR: "/evidence" } : {}),
        // Docker injects a configured client proxy into every container. The services and the
        // tests' own loopback servers are local, so their requests must never go through that proxy.
        NO_PROXY: "database,objects,127.0.0.1,localhost",
        no_proxy: "database,objects,127.0.0.1,localhost",
      },
      command: ["bun", "scripts/run-conformance.ts", ...targets],
      depends_on: { database: { condition: "service_healthy" }, objects: { condition: "service_started" } },
    },
  },
  volumes: { objects: {} },
  networks: {
    default: process.env.SYNC_TEST_SUBNET ? { ipam: { config: [{ subnet: process.env.SYNC_TEST_SUBNET }] } } : {},
  },
};
function conformanceReport(reports: string, index: number, file: string) {
  const status = JSON.parse(readFileSync(join(reports, `${index}.json`), "utf8"));
  const expected = relative(root, file).replaceAll("\\", "/");
  if (
    status.file !== `/repo/${expected}` ||
    status.signal ||
    status.unhandledErrors !== false ||
    ![0, 1].includes(status.exitCode)
  )
    throw new Error(`Invalid conformance completion: ${file}`);
  const xml = readFileSync(join(reports, `${index}.xml`), "utf8");
  if (!xml.includes("</testsuites>") || /<testsuites\b[^>]*\berrors="[1-9]\d*"/.test(xml))
    throw new Error(`Conformance setup or teardown failed: ${file}`);
  const registered = quarantineRegistry.filter(
    (entry) =>
      entry.runner === "bun" && entry.file === expected && matchesPlatform(entry, process.platform, process.arch),
  );
  const native = junitCases(xml).map((entry) => {
    const normalized = entry.file.startsWith("/repo/")
      ? entry.file.slice("/repo/".length)
      : relative(root, resolve(import.meta.dir, "..", entry.file)).replaceAll("\\", "/");
    return { ...entry, file: normalized, id: `${normalized}${entry.id.slice(entry.file.length)}` };
  });
  if (!native.length || native.some((entry) => entry.file !== expected))
    throw new Error(`Missing or unexpected conformance cases: ${file}`);
  if (process.env.E2E_TEST_LANE === "quarantine") {
    const result = verifyQuarantineReport(xml, registered, "/repo", "/repo/packages/pstdio-sync-contracts");
    if (status.exitCode !== 0 && result.failures === 0)
      throw new Error(`Conformance failed outside registered cases: ${file}`);
  } else {
    assertStableQuarantineExclusions(native, registered, true);
    if (status.exitCode !== 0) throw new Error(`Conformance failed: ${file}`);
  }
  return native;
}
async function reportConformance(evidence: string, reports: string) {
  const cases: ReturnType<typeof junitCases> = [];
  let reportError: string | null = null;
  try {
    for (const [index, file] of selectedFiles.entries()) cases.push(...conformanceReport(reports, index, file));
  } catch (error) {
    reportError = String(error);
    process.exitCode = 1;
  }
  await writeFile(
    evidence,
    JSON.stringify({
      ...bunRunIdentity(root),
      complete: !reportError,
      reportError,
      cases,
      reportedFiles: [...new Set(cases.map((entry) => entry.file))],
    }),
  );
}
async function compose(...args: string[]) {
  const process = Bun.spawn(["docker", "compose", "-f", file, "-p", project, ...args], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await process.exited;
  if (code !== 0) throw new Error(`Isolated conformance command failed (${code})`);
}
try {
  await writeFile(file, JSON.stringify(config));
  if (manifest) await appendFile(manifest, `${JSON.stringify({ project, file })}\n`);
  await compose("up", "-d", "database", "objects");
  await compose("run", "--rm", "tester");
} finally {
  try {
    await compose("down", "--volumes", "--remove-orphans");
    if (evidence && reports) await reportConformance(evidence, reports);
  } finally {
    if (!manifest) await rm(dir, { recursive: true, force: true });
  }
}
