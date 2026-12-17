import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [base, candidate] = process.argv.slice(2);
const output = resolve(import.meta.dirname, "../../../../test-results/webview-opening-paired");
mkdirSync(output, { recursive: true });
const outcomes = [];
for (const [index, checkout] of [base, candidate, base, candidate].entries()) {
  const name = `${index + 1}-${checkout === base ? "base" : "candidate"}`;
  const sample = join(output, name);
  mkdirSync(sample);
  for (const file of ["run-webview-opening.ts", "webview-opening.diagnostic.ts", "webview-opening-desktop.ts", "webview-opening-fixture.ts", "webview-opening-profile.ts"]) {
    cpSync(join(import.meta.dirname, file), join(checkout, "packages/e2e/src/perf", file));
  }
  const folder = join(checkout, "test-results/webview-opening");
  if (existsSync(folder)) renameSync(folder, join(checkout, "test-results", name + "-previous"));
  console.log("Starting", name, new Date().toISOString());
  const code = await Bun.spawn(["bun", "packages/e2e/src/perf/run-webview-opening.ts"], {
    cwd: checkout, stdout: "inherit", stderr: "inherit",
    env: { ...process.env, WEBVIEW_OPEN_BASELINE: checkout === base ? "1" : "0" },
  }).exited;
  for (const file of ["results.json", "startup-and-prewarm.json", "browser-errors.json"]) {
    if (existsSync(join(folder, file))) cpSync(join(folder, file), join(sample, file === "results.json" ? "result.json" : file));
  }
  const rows = existsSync(join(sample, "result.json")) ? JSON.parse(readFileSync(join(sample, "result.json"), "utf8")).results : [];
  outcomes.push({ name, code, count: rows.length, misses: rows.filter((row: { useful: number; scenario: string; fresh?: number }) =>
    row.useful > 500 || (row.scenario === "reload" && (row.fresh ?? Infinity) > 500)).length });
  writeFileSync(join(output, "results.json"), JSON.stringify(outcomes));
}
if (outcomes.some(item => item.code || item.count !== 10 || item.misses)) process.exitCode = 1;
