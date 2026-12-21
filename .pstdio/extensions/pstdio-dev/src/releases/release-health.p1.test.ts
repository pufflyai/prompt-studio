import { expect, test } from "bun:test";
import { listReleaseJobs, type ReleaseRun } from "./github";
import { syncHealth } from "./history";
import { etaSeries, releaseEta, repairLabel } from "./release-eta";
import { emptyCounts, isTestJob, testJobCategory } from "./test-counts";
import type { ReleaseHealth } from "./types";

const job = (name: string, failedTests = 0) => ({ name, url: name, conclusion: "failure", failedTests });
const run = (overrides: Partial<ReleaseHealth> = {}): ReleaseHealth => ({
  id: 1,
  attempt: 1,
  evidenceVersion: 2,
  createdAt: "2026-12-18T21:17:21Z",
  sha: "abc",
  url: "",
  title: "Release Packages",
  status: "completed",
  conclusion: "failure",
  counts: { ...emptyCounts(), reports: 1, failed: 3 },
  failedCategories: { backend: 1, "end-to-end": 2 },
  testJobs: 4,
  reportedJobs: 4,
  pendingJobs: 0,
  failedJobs: [
    job("production / functional / windows_native_contracts (process-security)", 1),
    job("production / functional / packaged_toolchain / verify (cli-win-arm64 1/1)"),
    job("production / functional / e2e_P1 (3/6)", 1),
    job("production / functional / e2e_P2 (6/12)", 1),
    job("production / functional / validation_results"),
    job("production / functional / production_ci_passed"),
    job("production / certify"),
  ],
  published: false,
  errors: [],
  ...overrides,
});

test("Windows native contracts contribute to backend test results", () => {
  const name = run().failedJobs[0]!.name;
  expect(isTestJob(name)).toBe(true);
  expect(testJobCategory(name)).toBe("backend");
});

test("three failed tests and an ARM64 cleanup failure block four jobs, excluding downstream gates", () => {
  expect(releaseEta(run())).toMatchObject({ blocking: 4, hours: 2, withoutFailures: 1 });
});

test("failed release gates count even when there are no failed tests", () => {
  const gate = run({ counts: emptyCounts(), failedCategories: {}, failedJobs: [job("production / certify")] });
  expect(etaSeries([gate], "day")[0]?.latest.blocking).toBe(1);
});

test("a new active candidate supersedes older results without claiming a clean release", () => {
  const active = run({
    id: 2,
    createdAt: "2026-12-18T22:00:00Z",
    status: "in_progress",
    conclusion: null,
    pendingJobs: 2,
    failedJobs: [job("production / functional / components_P1 (ui)", 1)],
  });
  expect(etaSeries([active, run()], "day")[0]?.latest).toMatchObject({ blocking: 1, partial: true });
  const missing = run({ ...active, errors: ["HTTP 502"], counts: emptyCounts(), failedCategories: {}, failedJobs: [] });
  expect(etaSeries([run(), missing], "day")[0]?.latest.blocking).toBeUndefined();
});

test("successful publication with evidence clears the blocker count and ignores quarantine failures", () => {
  const success = run({ published: true, conclusion: "success", failedJobs: [], failedCategories: { quarantine: 3 } });
  expect(releaseEta(success)).toMatchObject({ blocking: 0, hours: 0, partial: false });
});

test("a gateway failure mid-pagination restarts with smaller pages and keeps the publish job", async () => {
  const calls: string[] = [];
  const ctx = {
    process: {
      run: async ({ command }: { command: string[] }) => {
        const path = command.find((part) => part.includes("/jobs?"))!;
        calls.push(path);
        if (calls.length === 1) return { exitCode: 1, stderr: "gh: Server Error (HTTP 502)", stdout: '{"id":1}\n' };
        return { exitCode: 0, stdout: '{"id":1}\n{"id":2,"name":"publish","conclusion":"success"}\n', stderr: "" };
      },
    },
  } as unknown as Parameters<typeof listReleaseJobs>[0];
  const jobs = await listReleaseJobs(ctx, { id: 50403012248, run_attempt: 2 } as ReleaseRun);
  expect(calls[1]).toContain("50403012248/attempts/2/jobs?per_page=20");
  expect(jobs.map(({ id }) => id)).toEqual([1, 2]);
});

test("the day retains the earlier peak after stable publishes and a build-only nightly follows", () => {
  const clean = run({
    id: 2,
    createdAt: "2026-12-18T22:36:32Z",
    published: true,
    conclusion: "success",
    counts: { ...emptyCounts(), reports: 1 },
    failedCategories: {},
    failedJobs: [],
  });
  const nightly = run({ ...clean, id: 3, createdAt: "2026-12-18T23:40:00Z", testJobs: 0, counts: emptyCounts() });
  const point = etaSeries([run(), clean, nightly], "day")[0]!;
  expect(point.peak.blocking).toBe(4);
  expect(point.latest.run.id).toBe(clean.id);
  expect(point.latest.blocking).toBe(0);
});

test("refresh repairs cached Windows evidence outside the ten newest runs and measures the entire rerun", async () => {
  const sources = Array.from({ length: 11 }, (_, i) => ({
    id: 11 - i,
    path: ".github/workflows/release-packages.yml",
    run_attempt: 2,
    status: "completed",
    conclusion: "failure",
    created_at: "2026-12-18T21:00:00Z",
    run_started_at: "2026-12-18T21:50:00Z",
    updated_at: "2026-12-18T22:00:00Z",
  }));
  const files = new Map([
    [
      "releases/history.json",
      JSON.stringify({
        runs: [
          run({
            id: 42,
            evidenceVersion: undefined,
            counts: emptyCounts(),
            errors: ["HTTP 502"],
            testJobs: 0,
            failedJobs: [],
            published: null,
          }),
          run({ attempt: 2, evidenceVersion: undefined, counts: emptyCounts(), failedCategories: {} }),
        ],
      }),
    ],
    ["releases/jobs/12.json", JSON.stringify({ ...emptyCounts(), reports: 1, failed: 1 })],
  ]);
  const ctx = {
    extensionFiles: {
      exists: async (key: string) => files.has(key),
      readText: async (key: string) => files.get(key),
      writeText: async (key: string, value: string) => files.set(key, value),
    },
    process: {
      run: async ({ command }: { command: string[] }) => {
        const path = command.join(" ");
        let stdout = "";
        if (path.includes("/workflows/")) stdout = JSON.stringify({ workflow_runs: sources });
        if (path.endsWith("/runs/42")) stdout = JSON.stringify({ ...sources[0], id: 42 });
        if (path.includes("/jobs?"))
          stdout = JSON.stringify({
            id: 12,
            name: run().failedJobs[0]!.name,
            status: "completed",
            conclusion: "failure",
          });
        return { exitCode: 0, stdout, stderr: "" };
      },
    },
  } as unknown as Parameters<typeof syncHealth>[0];
  await syncHealth(ctx, async () => {}, true);
  const runs = JSON.parse(files.get("releases/history.json")!).runs as ReleaseHealth[];
  expect(runs.find((r) => r.id === 42)).toMatchObject({ errors: [], counts: { failed: 1 } });
  expect(runs.find((r) => r.id === 1)).toMatchObject({
    failedCategories: { backend: 1 },
    runDurationSeconds: 3600,
    counts: { failed: 1 },
  });
});

test("a setup cancellation does not inherit repair time from a passing job's failed assertion", () => {
  const result = releaseEta(
    run({
      evidenceVersion: 2,
      conclusion: "cancelled",
      failedCategories: { packages: 1 },
      failedJobs: [
        {
          ...job("production / functional / harness_cli_support / harness-pi (minimum, Windows)"),
          conclusion: "cancelled",
        },
        job("production / certify"),
      ],
    }),
  );
  expect(result).toMatchObject({ blocking: 1, withoutFailures: 1, hours: 0 });
  expect(repairLabel(result)).toBe("Unknown");
});

test("whole-run cancellation is not a collection of failed builds", () => {
  const canceled = run({
    conclusion: "cancelled",
    counts: emptyCounts(),
    testJobs: 0,
    failedCategories: {},
    failedJobs: ["release_build", "publish", "version_pr"].map((name) => ({ ...job(name), conclusion: "cancelled" })),
  });
  expect(releaseEta(canceled).blocking).toBeUndefined();
  expect(etaSeries([canceled], "run")).toHaveLength(0);
});

test("post-publication work and failures from successful jobs cannot block a shipped candidate", () => {
  const published = run({
    evidenceVersion: undefined,
    published: true,
    failedJobs: [job("version_pr"), job("benchmarks"), job("nightly_prune")],
  });
  expect(releaseEta(published)).toMatchObject({ blocking: 0, hours: 0 });
  expect(releaseEta(run({ evidenceVersion: undefined, conclusion: "success", failedJobs: [] }))).toMatchObject({
    blocking: 0,
    hours: 0,
  });
});

test("stale results and legacy cancellations cannot masquerade as known blockers", () => {
  const unknown = run({ published: null, errors: ["cannot load the new attempt"] });
  const old = run({
    evidenceVersion: undefined,
    conclusion: "cancelled",
    failedJobs: [{ name: "production / functional / components_P1 (ui)", url: "" }],
  });
  for (const candidate of [unknown, old]) {
    expect(releaseEta(candidate).blocking).toBeUndefined();
    expect(repairLabel(releaseEta(candidate))).toBe("Unknown");
  }
});
