import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readNightlySourceProducer } from "../badges/nightly-source-evidence";
import { createCiTestPlan } from "./ci-test-plan";
import { integrationCoverage } from "./coverage-ownership";
import { resolveCiScope } from "./pull-request-ci-scope";
import { priorityFromFile } from "./test-discovery";

const database = "pst-db-migration";
const packages = ["pst-db", database].map((name) => ({
  name,
  dir: `packages/${name}`,
  dependencies: name === database ? ["pst-db"] : [],
  scripts: {},
}));
const source = { sha: "candidate", tree: "tree", policy: "policy", dirty: false };
const tests = packages.flatMap(({ dir }) => [
  `${dir}/src/model.p0.test.ts`,
  `${dir}/src/pglite-lock.p1.test.ts`,
  `${dir}/src/upgrade.p2.test.ts`,
]);

test.each(["pull_request", "merge_group", "workflow_dispatch"])("%s isolates migration checks by priority", (event) => {
  const scope = resolveCiScope({ event, changedFiles: ["scripts/ci/test-selection.ts"], packages, tests });
  const plan = createCiTestPlan(scope, packages, tests, source);
  for (const { name, dir } of packages) {
    for (const file of tests.filter((test) => test.startsWith(`${dir}/`))) {
      const priority = priorityFromFile(file);
      const runs = plan.runs.filter((run) => run.target.platform === "linux" && run.files.includes(file));
      const selected = event === "workflow_dispatch" || priority !== "P2";
      expect(runs.map((run) => run.job)).toEqual(selected ? [`database-${name}-${priority}-1/1`] : []);
    }
  }
  if (event === "workflow_dispatch") {
    const native = plan.runs.filter((run) => run.target.platform === "win32" && run.owner === database);
    expect(native.flatMap((run) => run.files)).toEqual([`packages/${database}/src/pglite-lock.p1.test.ts`]);
    expect(native[0]?.windowsAllowance).toBe(true);
  }
});

test("migration changes own the same packaged database checks as live storage changes", () => {
  const { owners, targets } = integrationCoverage("packages/e2e/src/packaged/packaged-database-maintenance.p1.test.ts");
  expect(owners).toContain(database);
  expect(targets).toContain("win32-x64");
  expect(targets).toContain("darwin-arm64");
});

test("single-shard migration coverage still requires complete nightly evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "migration-coverage-"));
  const file = join(root, "cases.json");
  const report = {
    sourceSha: source.sha,
    packageDir: `packages/${database}`,
    lane: "stable",
    priority: "P1",
    complete: true,
    exitCode: 0,
    reportedFiles: [`packages/${database}/src/upgrade.p1.test.ts`],
    coverage: { sourceRoot: "repository", file: "coverage.lcov" },
  };
  try {
    writeFileSync(file, JSON.stringify(report));
    writeFileSync(join(root, "coverage.lcov"), "end_of_record");
    expect(readNightlySourceProducer(root, root, source.sha)).toEqual([{ packageDir: root, content: "end_of_record" }]);
    writeFileSync(file, JSON.stringify({ ...report, complete: false }));
    expect(() => readNightlySourceProducer(root, root, source.sha)).toThrow("Invalid nightly source evidence");
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
