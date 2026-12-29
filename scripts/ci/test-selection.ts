import { relative } from "node:path";
import { canvasTestOwner } from "./canvas-test-owner";
import { selectIntegrationFiles } from "./coverage-ownership";
import { partitionPackageChecks } from "./package-check-matrix";
import { productionDesktopPlatforms, productionToolchainPlatforms } from "./production-platforms";
import { priorityFromFile, testRunner } from "./test-discovery";
import { shardTestFiles } from "./test-file-shards";
import type { TestPriority } from "./test-policy";
import { matchesPlatform, quarantineRegistry, quarantineRunnerForTest } from "./test-quarantine";
import { compatibleTestTimings, type TestTimingSnapshot } from "./test-timing-snapshot";
import type { readWorkspacePackages } from "./workspace-packages";

type WorkspacePackage = ReturnType<typeof readWorkspacePackages>[number];

// Each contract job spends most of a minute on setup before short tests. Two shards keep the
// queue's job count low while the longest shard stays within its critical path.
const contractJobs = 2;

// These packages run by priority in dedicated shards, outside the generic package and contract jobs.
export const databaseTestOwners = new Set(["pst-api", "pst-db", "pst-db-migration"]);

const partition = (files: string[], maximum: number, target: number, timings: Record<string, number>) => {
  const count = Math.min(maximum, Math.ceil(files.length / target));
  return Array.from(
    { length: count },
    (_, index) => shardTestFiles(files, { shard: `${index + 1}/${count}`, timings }).files,
  );
};

const fileRows = (files: string[], count: number, priority: TestPriority) =>
  Array.from({ length: Math.min(files.length, count) }, (_, index) => ({
    priority,
    shard: index + 1,
    total: Math.min(files.length, count),
    files: JSON.stringify(files.map((file) => relative("packages/e2e", file).replaceAll("\\", "/"))),
  }));

const componentRows = (files: string[], packages: WorkspacePackage[], owners: string[], priorities: TestPriority[]) => {
  const sourceOwners = packages.filter(
    (pkg) =>
      owners.includes(pkg.name) &&
      files.some((file) => file.startsWith(`packages/canvas-tests/src/ui/${pkg.dir.split("/").at(-1)}/`)),
  );
  const selected = files.filter((file) => {
    if (testRunner(file) !== "component") return false;
    const sourceOwner = canvasTestOwner(packages, file.split("/")[4]!);
    if (sourceOwners.length) return sourceOwner !== undefined && sourceOwners.includes(sourceOwner);
    return owners.includes("canvas-tests");
  });
  return priorities.flatMap((priority) => {
    const matching = selected.filter((file) => priorityFromFile(file) === priority);
    return [...new Set(matching.map((file) => file.split("/")[4]!))].sort().map((owner) => ({
      package: owner,
      project: canvasTestOwner(packages, owner)!.name,
      priority,
      files: JSON.stringify(
        matching
          .filter((file) => file.split("/")[4] === owner)
          .map((file) => file.replace("packages/canvas-tests/", "")),
      ),
    }));
  });
};

export const selectCiTests = (
  files: string[],
  packages: WorkspacePackage[],
  owners: string[],
  priorities: TestPriority[],
  timingSnapshot?: TestTimingSnapshot,
  coverage = false,
  requiredProfile = false,
) => {
  const functional = priorities.filter((priority) => priority !== "P0");
  const selected = files.filter((file) => {
    const owner = packages.find((pkg) => file.startsWith(`${pkg.dir}/`));
    return owner && owners.includes(owner.name);
  });
  const databaseMatrix = priorities.flatMap((priority) =>
    packages
      .filter((pkg) => databaseTestOwners.has(pkg.name))
      .flatMap((pkg) => {
        const matching = selected.filter(
          (file) => file.startsWith(`${pkg.dir}/`) && /\.test\.tsx?$/.test(file) && priorityFromFile(file) === priority,
        );
        const api = pkg.name === "pst-api";
        let maximum = 3;
        let target = 25;
        if (api) {
          maximum = 4;
          target = 100;
        }
        if (api && priority === "P1") {
          maximum = requiredProfile ? 6 : 5;
          target = 50;
        }
        const timings = compatibleTestTimings(timingSnapshot, {
          kind: "file",
          profile: `${pkg.name}/${api ? "api" : "bun"}`,
          host: "linux/x64",
          configuration: `source:stable:${priority}`,
          coverage,
        });
        const rows = partition(matching, maximum, target, timings);
        return rows.map((row, index) => ({
          package: pkg.name,
          priority,
          shard: `${index + 1}/${rows.length}`,
          files: JSON.stringify(row.map((file) => file.slice(pkg.dir.length + 1))),
        }));
      }),
  );
  const bunContractMatrix = functional.flatMap((priority) => {
    const names = packages
      .filter(
        (pkg) =>
          !databaseTestOwners.has(pkg.name) &&
          selected.some(
            (file) =>
              file.startsWith(`${pkg.dir}/`) && testRunner(file) === "bun" && priorityFromFile(file) === priority,
          ),
      )
      .map((pkg) => pkg.name);
    return partitionPackageChecks(
      names,
      contractJobs,
      compatibleTestTimings(timingSnapshot, {
        kind: "package",
        profile: "contracts",
        host: "linux/x64",
        configuration: `source:stable:${priority}`,
        coverage,
      }),
    ).map((row) => ({ ...row, priority }));
  });
  const app = selected.filter((file) => testRunner(file) === "app");
  const appMatrix = functional.flatMap((priority) =>
    fileRows(
      app.filter((file) => priorityFromFile(file) === priority),
      priority === "P1" ? 6 : 12,
      priority,
    ),
  );
  const packagedMatrix = functional.flatMap((priority) =>
    ["packaged-cli", "packaged-browser", "vite"].flatMap((runner) => {
      const matching = selected.filter((file) => testRunner(file) === runner && priorityFromFile(file) === priority);
      let shards = 1;
      if (requiredProfile && priority === "P1" && runner === "packaged-cli") shards = 2;
      if (priority === "P2" && runner === "packaged-cli") shards = 4;
      if (priority === "P2" && runner === "packaged-browser") shards = requiredProfile ? 6 : 3;
      const suite = runner.replace("packaged-", "");
      return fileRows(matching, shards, priority).map((row) => ({ ...row, suite, shard: `${row.shard}/${row.total}` }));
    }),
  );
  return {
    integrationMatrix: priorities.flatMap((priority) =>
      partitionPackageChecks(
        packages
          .filter((pkg) =>
            selected.some(
              (file) =>
                file.startsWith(`${pkg.dir}/`) &&
                testRunner(file) === "integration" &&
                priorityFromFile(file) === priority,
            ),
          )
          .map((pkg) => pkg.name),
        contractJobs,
      ).map((row) => ({ ...row, priority })),
    ),
    databaseMatrix,
    bunContractMatrix,
    appMatrix,
    packagedMatrix,
    componentMatrix: componentRows(files, packages, owners, functional),
  };
};

type Packages = ReturnType<typeof readWorkspacePackages>;
const linux = { os: "ubuntu-24.04", platform: "linux", arch: "x64" };

export const selectEditedTests = (files: string[], packages: Packages, coveredFiles = new Set<string>()) => {
  const groups = new Map<
    string,
    { owner: string; runner: string; priority: string; subgroup: string; files: string[] }
  >();
  for (const file of files) {
    const priority = priorityFromFile(file)!;
    const runner = testRunner(file);
    // Frozen measurements stay in dedicated nightly/release qualification, even when edited.
    if (runner === "performance") continue;
    const owner = packages.find((pkg) => file.startsWith(`${pkg.dir}/`))?.name ?? "repository";
    const subgroup = runner === "desktop" && file.includes("/packaged-") ? "packaged" : "source";
    const key = `${owner}:${runner}:${priority}:${subgroup}`;
    const group = groups.get(key) ?? { owner, runner, priority, subgroup, files: [] };
    group.files.push(file);
    groups.set(key, group);
  }
  // PR checks guard the nightly, so edited tests run on the nightly's hosts.
  const rows = [...groups.values()].flatMap((group) => {
    let platforms = [linux];
    if (group.runner === "desktop" || group.owner === "@pstdio/desktop")
      platforms = productionDesktopPlatforms("nightly");
    if (group.runner === "packaged-cli")
      platforms = productionToolchainPlatforms("nightly")
        .filter((row) => row.shard === 1 && row.priorities.split(",").includes(group.priority))
        .map((row) => {
          const [, platform, arch] = row.platform_pkg.split("-");
          return { os: row.os, platform: platform!, arch: arch! };
        });
    return platforms.flatMap((platform) => {
      const covered =
        platform.platform === "linux" &&
        (group.files.every((file) => coveredFiles.has(file)) ||
          (group.priority === "P0" && ["bun", "api", "integration"].includes(group.runner)));
      const quarantined = new Set(
        quarantineRegistry
          .filter(
            (entry) =>
              entry.runner === quarantineRunnerForTest(group.runner) &&
              matchesPlatform(entry, platform.platform, platform.arch),
          )
          .map((entry) => entry.file),
      );
      let selected = covered ? group.files.filter((file) => quarantined.has(file)) : group.files;
      if (["desktop", "packaged-cli", "packaged-browser"].includes(group.runner))
        selected = selectIntegrationFiles(selected, platform);
      // Each edited file starts an isolated runner. Spread that startup cost
      // over the same number of jobs, even when the last batch is small.
      return partition(selected, Math.ceil(selected.length / 8), 8, {}).map((files, index) => {
        return {
          name: `${group.owner} ${group.runner} ${group.subgroup} ${group.priority} ${index + 1} ${platform.os}`,
          ...platform,
          owner: group.owner,
          runner: group.runner,
          priority: group.priority,
          files: JSON.stringify(files),
          stable: !covered,
          quarantine: files.some((file) => quarantined.has(file)),
          suite: "",
          // Desktop checks drive Electron, never a Playwright browser.
          browser: !["bun", "api", "integration", "desktop"].includes(group.runner),
          desktop: group.runner === "desktop",
          // The Playwright image ships browsers and their libraries, so Linux rows download no Ubuntu
          // packages. Rows stay on the native host their nightly suite uses: desktop configures
          // Electron's sandbox with sudo, and the packaged CLI suite runs on native toolchain hosts.
          container:
            platform.platform === "linux" &&
            !["bun", "api", "integration", "desktop", "packaged-cli"].includes(group.runner),
        };
      });
    });
  });
  if (rows.length > 256) throw new Error("Edited tests exceed the matrix limit; split this PR");
  return rows;
};

// The original root/package default excludes separately scheduled integration, packaged and desktop journeys.
// An explicit priority or file request can select those families without broadening the default command.
export const selectLocalTests = (files: string[], explicit: boolean) =>
  explicit
    ? files
    : files.filter((file) => {
        const runner = testRunner(file);
        return (
          !["integration", "packaged-cli", "packaged-browser", "desktop", "performance", "browser-helper"].includes(
            runner,
          ) &&
          !file.startsWith("packages/e2e/src/packaged/") &&
          !file.startsWith("clients/desktop/src/e2e/")
        );
      });
