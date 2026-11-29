import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { Client } from "pg";
import { matchesPlatform, quarantinePattern, quarantineRegistry } from "../../../scripts/ci/test-quarantine";
import { conformanceFiles } from "./conformance-files";

// Readiness is setup, outside the test bodies and their unchanged allowances.
const endpoint = process.env.SYNC_TEST_OBJECT_ENDPOINT!;
let ready = false;
let lastResult = "no response";
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    const response = await fetch(`${endpoint}/health`);
    ready = response.ok;
    lastResult = `HTTP ${response.status} ${(await response.text()).trim()}`;
  } catch (error) {
    lastResult = error instanceof Error ? error.message : String(error);
  }
  if (ready) break;
  await Bun.sleep(500);
}
if (!ready) throw new Error(`Test object storage at ${endpoint} did not become ready. Last result: ${lastResult}`);
console.log(`Test object storage ready at ${endpoint}`);

const files = conformanceFiles(process.argv.slice(2), (process.env.TEST_PRIORITIES ?? "P1").split(","));
const admin = new Client({ connectionString: process.env.SYNC_TEST_DATABASE_URL });
await admin.connect();
const failed: string[] = [];
const root = resolve(import.meta.dir, "../../..");
const reports = process.env.SYNC_TEST_REPORT_DIR;
const quarantine = process.env.E2E_TEST_LANE === "quarantine";
if (reports) mkdirSync(reports, { recursive: true });
try {
  for (const [index, file] of files.entries()) {
    const name = `conformance_${crypto.randomUUID().replaceAll("-", "")}`;
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(process.env.SYNC_TEST_DATABASE_URL!);
    url.pathname = `/${name}`;
    try {
      const registered = quarantineRegistry.filter(
        (entry) =>
          entry.runner === "bun" &&
          entry.file === relative(root, file).replaceAll("\\", "/") &&
          matchesPlatform(
            entry,
            process.env.SYNC_TEST_SELECTION_PLATFORM ?? process.platform,
            process.env.SYNC_TEST_SELECTION_ARCH ?? process.arch,
          ),
      );
      if (quarantine && !registered.length) throw new Error(`Unregistered conformance quarantine: ${file}`);
      const included = quarantinePattern(
        registered,
        "bun",
        process.env.SYNC_TEST_SELECTION_PLATFORM ?? process.platform,
        (process.env.SYNC_TEST_SELECTION_ARCH ?? process.arch) as NodeJS.Architecture,
      );
      const pattern = quarantine ? included : included && `^(?!.*${included}).*$`;
      const child = Bun.spawn(
        [
          "bun",
          "test",
          file,
          ...(process.env.CI_PRIORITY === "P1" ? ["--bail=1"] : []),
          ...(pattern ? ["--test-name-pattern", pattern] : []),
          ...(!quarantine && registered.length ? ["--pass-with-no-tests"] : []),
          ...(reports ? ["--reporter=junit", "--reporter-outfile", join(reports, `${index}.xml`)] : []),
        ],
        {
          env: { ...process.env, SYNC_TEST_DATABASE_URL: url.toString() },
          stdout: "inherit",
          stderr: "inherit",
        },
      );
      const exitCode = await child.exited;
      if (reports)
        writeFileSync(join(reports, `${index}.json`), JSON.stringify({ file, exitCode, signal: child.signalCode }));
      if (exitCode) {
        failed.push(file);
        if (process.env.CI_PRIORITY === "P1") break;
      }
    } finally {
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    }
  }
} finally {
  await admin.end();
}
for (const file of failed) console.error(`Conformance failed: ${file}`);
process.exitCode = failed.length ? 1 : 0;
