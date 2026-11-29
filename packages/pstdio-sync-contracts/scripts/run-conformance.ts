import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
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
const completed: Array<{
  index: number;
  file: string;
  exitCode: number;
  signal: string | number | null;
  unhandledErrors: boolean;
}> = [];
async function tee(stream: ReadableStream<Uint8Array>, target: NodeJS.WriteStream) {
  const decoder = new TextDecoder();
  let output = "";
  for await (const chunk of stream) {
    target.write(chunk);
    output += decoder.decode(chunk, { stream: true });
  }
  return stripVTControlCharacters(output + decoder.decode());
}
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
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const output = Promise.all([tee(child.stdout, process.stdout), tee(child.stderr, process.stderr)]);
      const exitCode = await child.exited;
      const [stdout, stderr] = await output;
      const unhandledErrors = [stdout, stderr].some(
        (text) => /^# Unhandled error between tests\s*$/m.test(text) || /^\s*[1-9]\d* errors?\s*$/m.test(text),
      );
      if (reports) {
        writeFileSync(join(reports, `${index}.stdout.log`), stdout);
        writeFileSync(join(reports, `${index}.stderr.log`), stderr);
      }
      completed.push({ index, file, exitCode, signal: child.signalCode, unhandledErrors });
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
// Completion is authoritative only after every per-file database and the admin connection close.
// A known case failure must never conceal fixture teardown errors.
if (reports)
  for (const { index, ...status } of completed) writeFileSync(join(reports, `${index}.json`), JSON.stringify(status));
for (const file of failed) console.error(`Conformance failed: ${file}`);
process.exitCode = failed.length ? 1 : 0;
