import { execFile } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { uiFixtureExtensions } from "pst-scripts/testing";
import { preparePackagedExtensionSource, preparePackagedPackageArtifacts } from "../packaged/packaged-extension-source";
import { copyPreparedFixtures } from "./prepared-fixture-copy";

export const preparedUiSourcesPath = (home: string) => join(home, "fixtures", "sources.json");

// One execution prepares sources, public tarballs and package payloads. Borrowers
// copy only source; each timed runtime still installs its own dependencies.
const prepareFixtures = async (
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  packageArtifacts?: Readonly<Record<string, string>>,
  profile: "candidate" | "compatibility" = "candidate",
) => {
  const names = JSON.parse(env.E2E_FIXTURE_EXTENSIONS ?? JSON.stringify(uiFixtureExtensions)) as string[];
  // Older production providers keep the public contract they were built against.
  // Planner explicitly exercises the candidate contract in this implementation.
  const dependencies = Object.fromEntries(
    names.map((name) => [name, profile === "compatibility" && name !== "pstdio-planner" ? "declared" : "candidate"]),
  ) as Record<string, "declared" | "candidate">;
  const started = performance.now();
  const reused = env.E2E_PREPARED_FIXTURES
    ? copyPreparedFixtures(env.E2E_PREPARED_FIXTURES, env.E2E_HOME!, names, dependencies)
    : undefined;
  if (reused) env.E2E_BUN_CACHE_DIR = reused.packageCache;
  await mkdir(env.E2E_BUN_CACHE_DIR!, { recursive: true });
  // Ordinary child installers must use the same owner as runtime and fixture installs.
  env.BUN_INSTALL_CACHE_DIR = env.E2E_BUN_CACHE_DIR;
  const installEnv = { ...env, HOME: env.E2E_HOME };
  const sources: Record<string, string> = reused?.sources ?? {};
  const artifacts =
    packageArtifacts ??
    (names.some((name) => !sources[name])
      ? preparePackagedPackageArtifacts(join(env.E2E_HOME!, "fixtures", "packages"))
      : undefined);
  // Preparations share one Bun cache; finish each installer before starting the next.
  for (const name of names) {
    const reusedSource = Boolean(sources[name]);
    let source = join(import.meta.dirname, "../../../../extensions", name);
    if (!reusedSource && name === "canvas" && dependencies[name] === "candidate") {
      // Canvas has migrated to the candidate page and live APIs. Stage it as a
      // separate consumer until the release pins catch up (PS-1673).
      const consumer = join(env.E2E_HOME!, "fixtures", "canvas-consumer");
      await cp(source, consumer, { recursive: true, filter: (path) => basename(path) !== "node_modules" });
      source = consumer;
    }
    if (!reusedSource)
      sources[name] = await preparePackagedExtensionSource(join(env.E2E_HOME!, "fixtures", name), source, {
        env: installEnv,
        signal,
        packageArtifacts: artifacts,
        dependencies: dependencies[name],
      });
    if (!reusedSource)
      await promisify(execFile)("bun", ["install", "--frozen-lockfile", "--ignore-scripts"], {
        cwd: sources[name],
        env: installEnv,
        signal,
      });
  }
  env.E2E_EXTENSION_SOURCES = JSON.stringify(sources);
  env.E2E_FIXTURE_DEPENDENCIES = JSON.stringify(dependencies);
  if (env.CI_PLAN_FIXTURE_STATS)
    await writeFile(
      env.CI_PLAN_FIXTURE_STATS,
      JSON.stringify({
        planDigest: env.CI_PLAN_DIGEST,
        runId: env.CI_PLAN_RUN_ID,
        executionId: env.CI_TEST_EXECUTION_ID,
        names,
        complete: !signal.aborted,
        elapsedMs: performance.now() - started,
        reuseHits: reused?.reuseHits ?? 0,
        bytesCopied: reused?.bytesCopied ?? 0,
        copyMs: reused?.copyMs ?? 0,
      }),
    );
  // Node globalSetup and the server launcher do not share process.env mutations.
  await mkdir(join(env.E2E_HOME!, "fixtures"), { recursive: true });
  await writeFile(preparedUiSourcesPath(env.E2E_HOME!), env.E2E_EXTENSION_SOURCES);
};

export const prepareUiFixtures = (
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  packageArtifacts?: Readonly<Record<string, string>>,
  profile: "candidate" | "compatibility" = "candidate",
) => prepareFixtures(env, signal, packageArtifacts, profile);

if (import.meta.main) {
  const directory = process.argv[process.argv.indexOf("--out") + 1];
  const names = process.argv[process.argv.indexOf("--extensions") + 1];
  if (!directory || !names) throw new Error("Expected fixture output and extension selection");
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await rm(join(directory, "sources.json"), { force: true });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      E2E_PREPARED_FIXTURES: undefined,
      E2E_HOME: directory,
      E2E_FIXTURE_EXTENSIONS: names,
      E2E_BUN_CACHE_DIR: join(directory, "bun-cache"),
    };
    await prepareUiFixtures(env, controller.signal);
    const sources = JSON.parse(env.E2E_EXTENSION_SOURCES!) as Record<string, string>;
    // Only package payloads are borrowed. Discard disposable setup installs before
    // publishing the handoff, so partial preparation is never reusable.
    for (const source of Object.values(sources))
      await rm(join(source, "node_modules"), { recursive: true, force: true });
    controller.signal.throwIfAborted();
    await writeFile(
      join(directory, "sources.json"),
      JSON.stringify({
        sources,
        packageCache: env.E2E_BUN_CACHE_DIR,
        dependencies: JSON.parse(env.E2E_FIXTURE_DEPENDENCIES!),
      }),
    );
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
