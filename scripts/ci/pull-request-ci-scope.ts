import { appendFileSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { changedFiles } from "./changed-files";
import { diagnosticScope } from "./ci-diagnostic-scope";
import { affectedPackages } from "./ci-packages";
import { createCiTestPlan } from "./ci-test-plan";
import { selectIntegrationFiles } from "./coverage-ownership";
import { integrationSourceOwners } from "./integration-source-owners";
import { nativeSourceGroups } from "./native-source-coverage";
import { partitionPackageChecks } from "./package-check-matrix";
import {
  harnessCliLanes,
  productionDesktopCheckPlatforms,
  productionToolchainPlatforms,
  quarantineBunHosts,
} from "./production-platforms";
import { plannedCiJobs, requiredCiJobs } from "./required-ci-jobs";
import { sourceCoverageArtifacts } from "./source-coverage-artifacts";
import { discoverTestFiles, priorityFromFile } from "./test-discovery";
import { testPlanSource } from "./test-plan-source";
import type { TestPriority } from "./test-policy";
import { quarantineFiles } from "./test-quarantine";
import { createTestRuns } from "./test-runs";
import { selectCiTests, selectEditedTests } from "./test-selection";
import { compatibleTestTimings, type TestTimingSnapshot } from "./test-timing-snapshot";
import { readWorkspacePackages } from "./workspace-packages";

interface CiScopeInput {
  event: string;
  changedFiles: string[];
  packages: ReturnType<typeof readWorkspacePackages>;
  tests: string[];
  profile?: string;
  releaseChannel?: string;
  signedCandidate?: boolean;
  legacyNativeUiQuarantine?: boolean;
  timingSnapshot?: TestTimingSnapshot;
  coverage?: boolean;
}
const documentation = (file: string) =>
  /\.(md|mdx|txt)$/.test(file) || file.startsWith("design/") || file === "LICENSE";

const sharedBuildInput = (file: string) =>
  file.startsWith("scripts/build/") || ["scripts/release/stage-package.ts", "scripts/test-setup.ts"].includes(file);

const stageFor = (event: string, production: boolean, profile?: string) => {
  if (production) return "full";
  if (event === "pull_request") return "pull_request";
  if (event === "push" && profile !== "merge_queue") return "main";
  return "merge_queue";
};

const prioritiesFor = (stage: ReturnType<typeof stageFor>): TestPriority[] => {
  if (stage === "full") return ["P0", "P1", "P2"];
  return stage === "main" ? ["P0"] : ["P0", "P1"];
};

// PRs and merge groups apply the same policy to their actual candidate and combined diff.
const runsFileCheck = (stage: ReturnType<typeof stageFor>, touched: boolean) =>
  stage === "full" || (stage !== "main" && touched);

// Every signed release validation (dry run, stable, patch) measures source coverage for the badge,
// and so does a manual source-only rehearsal with the nightly channel.
const measuresSourceCoverage = (production: boolean, releaseChannel: string, signedCandidate: boolean) =>
  production && (signedCandidate || releaseChannel === "nightly");

const coverageForScope = (input: CiScopeInput, production: boolean, channel: string, signedCandidate: boolean) =>
  input.coverage ?? measuresSourceCoverage(production, channel, signedCandidate);

const desktopRows = (
  releaseChannel: string,
  production: boolean,
  requiredProfile: boolean,
  signedCandidate: boolean,
) => {
  let clientRows = production ? productionDesktopCheckPlatforms(releaseChannel) : [];
  if (requiredProfile)
    clientRows = [{ target: "linux-x64", os: "ubuntu-latest", platform: "linux", arch: "x64", shard: 1, shards: 1 }];
  return clientRows.map((row) => ({
    ...row,
    os: row.platform === "linux" ? "ubuntu-latest" : row.os,
    tests: production,
    packaged: !signedCandidate || (releaseChannel === "nightly" && row.platform === "win32"),
  }));
};

export const ciDiffBase = (event?: string, eventPath?: string) => {
  if (event === "merge_group") return JSON.parse(readFileSync(eventPath!, "utf8")).merge_group.base_sha as string;
  if (event === "pull_request") return "HEAD^1";
};

const productionProfile = (event: string, profile?: string) =>
  ["production", "compatibility"].includes(profile ?? "") ||
  (event === "workflow_dispatch" && profile !== "merge_queue");

const integrationOwnersFor = (packages: CiScopeInput["packages"], code: string[], all: boolean) =>
  all ? packages.map((pkg) => pkg.name) : integrationSourceOwners(packages, code);

const requiredEditedRows = (
  input: CiScopeInput,
  source: ReturnType<typeof selectCiTests>,
  integrations: ReturnType<typeof selectCiTests>["packagedMatrix"],
) => {
  const covered = new Set<string>();
  const packagedQuarantineFiles = new Set<string>();
  for (const row of integrations) {
    for (const file of JSON.parse(row.files) as string[]) {
      const path = `packages/e2e/${file}`;
      covered.add(path);
      if (row.suite === "browser" || row.suite === "cli") packagedQuarantineFiles.add(path);
    }
  }
  for (const row of source.databaseMatrix) {
    const owner = input.packages.find((pkg) => pkg.name === row.package)!;
    for (const file of JSON.parse(row.files) as string[]) covered.add(`${owner.dir}/${file}`);
  }
  for (const [rows, runner] of [
    [source.bunContractMatrix, "bun"],
    [source.integrationMatrix, "integration"],
  ] as const)
    for (const row of rows)
      for (const run of createTestRuns(
        input.tests,
        input.packages.map((pkg) => ({ ...pkg, scripts: {} })),
        row.priority,
        {
          scope: row.packages.join(","),
          runner,
        },
      ))
        for (const file of run.files) covered.add(file);
  const edited = input.tests.filter(
    (file) =>
      input.changedFiles.includes(file) &&
      !packagedQuarantineFiles.has(file) &&
      priorityFromFile(file) !== "P3" &&
      !file.startsWith("clients/desktop/"),
  );
  return selectEditedTests(edited, input.packages, covered).filter((row) => row.platform === "linux");
};

const selectsNativeUiQuarantine = (input: CiScopeInput) =>
  input.legacyNativeUiQuarantine ||
  ["playwright-ui", "playwright-component", "playwright"].some((runner) =>
    quarantineFiles(runner, { platform: "darwin", arch: "arm64" }).some((file) => input.tests.includes(file)),
  );

export const resolveBaseScope = (input: CiScopeInput) => {
  const { event, changedFiles, packages, tests, profile, releaseChannel = "stable", signedCandidate = false } = input;
  for (const file of tests) priorityFromFile(file);
  const production = productionProfile(event, profile);
  const stage = stageFor(event, production, profile);
  const code = changedFiles.filter((file) => !documentation(file));
  const shared = code.some((file) => sharedBuildInput(file) || !packages.some((pkg) => file.startsWith(`${pkg.dir}/`)));
  let affectedOwners = affectedPackages(packages, code);
  if (shared || production) affectedOwners = packages.map((pkg) => pkg.name).sort();
  if (stage === "main") affectedOwners = [];
  const publicApi = code.some((file) => /^packages\/(sdk|ui|pstdio-api-contracts)\//.test(file));
  const extensions = code.some((file) => file.startsWith("extensions/"));
  const publishedExtensions = runsFileCheck(stage, shared || publicApi || extensions);
  // One Linux build per run feeds every host job that builds packages; each job still builds what it misses.
  const sharedBuild = affectedOwners.map((name) => `--scope ${name}`).join(" ");
  const integrationOwners = integrationOwnersFor(packages, code, shared || production);
  const coverage = coverageForScope(input, production, releaseChannel, signedCandidate);
  const requiredProfile = stage === "pull_request" || stage === "merge_queue";
  const checkOwners = requiredProfile ? packages.map((pkg) => pkg.name).sort() : affectedOwners;
  const matrices = selectCiTests(
    tests,
    packages,
    affectedOwners,
    prioritiesFor(stage),
    input.timingSnapshot,
    coverage,
    requiredProfile,
  );
  if (requiredProfile) {
    const baseline = selectCiTests(tests, packages, checkOwners, ["P0"], input.timingSnapshot, coverage);
    matrices.databaseMatrix = [
      ...baseline.databaseMatrix,
      ...matrices.databaseMatrix.filter((row) => row.priority !== "P0"),
    ];
    matrices.integrationMatrix = [
      ...baseline.integrationMatrix,
      ...matrices.integrationMatrix.filter((row) => row.priority !== "P0"),
    ];
  }
  const affectedIntegrations = requiredProfile
    ? selectCiTests(
        selectIntegrationFiles(
          tests.filter((file) => file.startsWith("packages/e2e/src/packaged/")),
          { platform: "linux", arch: "x64" },
          { changed: code, owners: integrationOwners },
        ),
        packages,
        packages.map((pkg) => pkg.name),
        ["P1", "P2"],
        input.timingSnapshot,
        coverage,
        requiredProfile,
      ).packagedMatrix
    : [];
  const componentMatrix = production ? matrices.componentMatrix : [];
  const browserSmoke = !production;
  const clientMatrix = desktopRows(releaseChannel, production, requiredProfile, signedCandidate);
  return {
    stage,
    production,
    changedFiles,
    requiredProfile,
    sourceCoverage: coverage,
    affectedOwners,
    integrationOwners,
    // Both gates include edited behavior tests; platform diagnostics remain outside the universal Linux profile.
    editedMatrix: requiredProfile ? requiredEditedRows(input, matrices, affectedIntegrations) : [],
    ...matrices,
    appMatrix: production ? matrices.appMatrix : [],
    // Shared CLI journeys have one Linux owner; native toolchain rows consume only their contracts.
    packagedMatrix: production ? matrices.packagedMatrix : affectedIntegrations,
    componentMatrix,
    clientMatrix,
    toolchainMatrix: production ? productionToolchainPlatforms(releaseChannel) : [],
    windows: production && clientMatrix.some((row) => row.platform === "win32"),
    quarantineBunOs: production ? quarantineBunHosts(releaseChannel) : [],
    quarantineNativeUi: production && selectsNativeUiQuarantine(input),
    harnessMatrix: production ? harnessCliLanes(releaseChannel) : [],
    componentChecks: componentMatrix.length > 0,
    databaseTests: matrices.databaseMatrix.length > 0,
    packageChecks: checkOwners.length > 0,
    packageMatrix: partitionPackageChecks(
      checkOwners,
      4,
      compatibleTestTimings(input.timingSnapshot, {
        kind: "package",
        profile: "package-checks",
        host: "linux/x64",
        configuration: "source:stable:P0",
        coverage,
      }),
    ),
    lernaFilter: affectedOwners.map((name) => `--scope ${name}`).join(" "),
    dockerBuild: production,
    harnessCli: production,
    license: runsFileCheck(
      stage,
      changedFiles.some((file) => ["package.json", "bun.lock"].includes(basename(file))),
    ),
    publishedExtensions,
    sharedBuild,
    sdkApiReport: runsFileCheck(stage, shared || publicApi),
    browserSmoke,
  };
};

export const resolveCiScope = (input: CiScopeInput) => {
  const native = ["windows", "macos"].includes(input.profile ?? "");
  if (native && input.signedCandidate) throw new Error("Native diagnostics cannot certify a signed release candidate");
  if (native && input.releaseChannel && input.releaseChannel !== "stable")
    throw new Error("Native diagnostics require the stable native lanes");
  return diagnosticScope(resolveBaseScope(native ? { ...input, profile: "production" } : input), input.profile);
};

if (import.meta.main) {
  let profile = process.env.CI_PROFILE || undefined;
  if (!profile && process.env.GITHUB_REF?.startsWith("refs/heads/test/ci-reliability/")) {
    profile = "production";
    if (process.env.GITHUB_REF.startsWith("refs/heads/test/ci-reliability/merge/")) profile = "merge_queue";
  }
  const scope = resolveCiScope({
    event: process.env.GITHUB_EVENT_NAME ?? "",
    changedFiles: changedFiles(process.cwd(), ciDiffBase(process.env.GITHUB_EVENT_NAME, process.env.GITHUB_EVENT_PATH)),
    packages: readWorkspacePackages(process.cwd()),
    tests: discoverTestFiles(process.cwd()),
    profile,
    releaseChannel: process.env.RELEASE_CHANNEL || undefined,
    signedCandidate: process.env.SIGNED_CANDIDATE === "true",
    // Diagnostics may run this source under an older workflow that schedules the lane unconditionally.
    legacyNativeUiQuarantine:
      process.env.GITHUB_ACTIONS === "true" &&
      Boolean(process.env.GITHUB_OUTPUT) &&
      process.env.NATIVE_UI_QUARANTINE_SELECTION !== "true",
  });
  const packages = readWorkspacePackages(process.cwd()).map((pkg) => ({ ...pkg, scripts: {} }));
  const plan = createCiTestPlan(scope, packages, discoverTestFiles(process.cwd()), testPlanSource(process.cwd()));
  await Bun.write("test-results/ci/plan.json", JSON.stringify(plan, null, 2));
  const outputs = Object.entries({
    ...scope,
    nativeSourceGroups,
    requiredJobs: requiredCiJobs(scope),
    gatePlan: plannedCiJobs(scope),
    coverageArtifacts: sourceCoverageArtifacts(scope, Number(process.env.GITHUB_RUN_ATTEMPT ?? 1)),
  }).map(([key, value]) => `${key}=${Array.isArray(value) ? JSON.stringify(value) : value}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join("\n")}\n`);
  const summary = [`## CI scope (${scope.stage})`, ...outputs.map((line) => `- ${line}`)].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  console.log(summary);
}
