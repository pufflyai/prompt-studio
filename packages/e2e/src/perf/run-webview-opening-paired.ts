// Both packaged revisions run serially on this job's one native desktop. No measurement retries.
import { strict as assert } from "node:assert";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [baselinePath, candidatePath] = process.argv.slice(2);
assert(baselinePath && candidatePath);
const root = resolve(import.meta.dirname, "../../../..");
const output = join(root, "test-results/webview-opening-paired");
const fixtures = join(root, "__test-tmp__/webview-opening-paired-fixtures");
mkdirSync(output, { recursive: true });
const results: { condition: string; observedCondition: string; prewarm: string; name: string }[] = [];
const failures: unknown[] = [];
const run = async (
  revision: string,
  checkout: string,
  action: string,
  condition?: string,
  prewarm?: string,
  name?: string,
) => {
  const directory = join(fixtures, revision);
  mkdirSync(directory, { recursive: true });
  const sample = name ? join(output, name) : undefined;
  const packageRoot = join(checkout, "clients/desktop/out/Prompt Studio-darwin-arm64/Prompt Studio.app/Contents");
  const child = Bun.spawn(
    [
      "bun",
      "--conditions=source",
      join(checkout, "packages/e2e/src/perf/webview-opening-first-click.diagnostic.ts"),
      action,
      directory,
      condition ?? "during-startup",
      prewarm ?? "on",
    ],
    {
      cwd: checkout,
      env: {
        ...process.env,
        PSTDIO_DESKTOP_EXECUTABLE: join(packageRoot, "MacOS/Prompt Studio"),
        E2E_PACKAGED_BINARY_PATH: join(packageRoot, "Resources/bin/pstdio"),
        WEBVIEW_OPEN_SAMPLE_OUTPUT: sample,
      },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  const code = await child.exited;
  if (action === "prepare" && existsSync(join(directory, "startup-and-prewarm.json"))) {
    const evidence = join(output, `prepare-${revision}`);
    mkdirSync(evidence, { recursive: true });
    cpSync(join(directory, "startup-and-prewarm.json"), join(evidence, "startup-and-prewarm.json"));
    if (existsSync(join(directory, "immutable-inputs.json")))
      cpSync(join(directory, "immutable-inputs.json"), join(evidence, "immutable-inputs.json"));
  }
  if (code !== 0) failures.push({ name: name ?? `${revision}-prepare`, code });
  if (sample && existsSync(join(sample, "result.json")))
    results.push({ name, ...JSON.parse(readFileSync(join(sample, "result.json"), "utf8")), exitCode: code });
  writeFileSync(join(output, "results.json"), JSON.stringify({ results, failures }, null, 2));
  return code;
};
for (const [label, checkout] of [
  ["candidate", candidatePath],
] as const) {
  // Copy the same diagnostic implementation, fixture and launch helper into each built revision.
  for (const name of [
    "webview-opening-first-click.diagnostic.ts",
    "webview-opening-fixture.ts",
    "webview-opening-profile.ts",
    "webview-opening-desktop.ts",
  ])
    cpSync(join(import.meta.dirname, name), join(checkout, "packages/e2e/src/perf", name));
  assert.equal(await run(label, checkout, "prepare"), 0, `${label} preparation failed`);
}
// Fixed binary and prepared home. Balance order within both conditions.
for (let pair = 0; pair < 4; pair++) {
  for (const condition of (pair % 2 ? ["settled", "during-startup"] : ["during-startup", "settled"])) {
    for (const prewarm of (pair % 2 ? ["on", "off"] : ["off", "on"])) {
      const name = `0${pair + 1}-${condition}-candidate-${prewarm}`;
      console.log(JSON.stringify({ event: "opening.paired.sample", name }));
      assert.equal(await run("candidate", candidatePath, "sample", condition, prewarm, name), 0, name);
    }
  }
}
assert.equal(results.length, 16);
assert.equal(failures.length, 0);
for (const result of results) assert.equal(result.condition, result.observedCondition, result.name);
