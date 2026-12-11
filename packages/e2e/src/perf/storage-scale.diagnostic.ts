import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { arch, cpus, freemem, platform, release, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { contract, type Profile, runBenchmarkCase, type Workload } from "storage-scale-fixture";
import { PACKAGED_BINARY_PATH } from "../packaged/packaged-helpers";
import { configuredContainer } from "./storage-scale-container";
import { sampleScaleRuntime } from "./storage-scale-samples";
import { readScaleSyncServiceState, scaleSyncServicePath } from "./storage-scale-sync-service";
import { enterMeasurementWindow } from "./storage-scale-window";

const option = (flag: string, fallback?: string) => {
  const at = process.argv.indexOf(flag);
  if (at === -1) return fallback;
  if (!process.argv[at + 1] || process.argv[at + 1].startsWith("--")) throw new Error(`Missing ${flag} value`);
  return process.argv[at + 1];
};

export const runScaleLayerCase = async (layer: string, input: Parameters<typeof runBenchmarkCase>[0]) => {
  if (layer !== "database") {
    const run = await runBenchmarkCase(input);
    if (!run.complete) throw new Error(`Layer case ${run.status}; partial output retained in ${layer}.jsonl`);
    return;
  }
  // The database entrypoint prepares and copies its fixture before supervising a fresh sample worker.
  const child = spawn(input.command, input.args, {
    cwd: input.cwd,
    stdio: ["ignore", input.stdout ?? "inherit", input.stderr ?? "inherit"],
  });
  const interrupt = () => child.kill("SIGINT");
  const terminate = () => child.kill("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", terminate);
  try {
    const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => done({ code, signal }));
    });
    if (result.code !== 0)
      throw new Error(
        `Database controller exited with ${result.signal ?? result.code}; partial output retained in database.jsonl`,
      );
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
};

const runLayer = async (kind: Workload, root: string, layer: string, emit: (data: object) => void) => {
  if (!["sync", "database"].includes(layer)) throw new Error("Unknown layer");
  const count = Number(option("--rows"));
  if (!contract.scaling[kind].includes(count)) throw new Error("Choose a frozen scaling workload");
  const repo = resolve(import.meta.dirname, "../../../..");
  const script =
    layer === "sync"
      ? "packages/pstdio-sync/src/relay/document-scale.diagnostic.ts"
      : "packages/pstdio-legacy-import/src/services/extension-storage/document-scale.diagnostic.ts";
  const phases = layer === "sync" ? ["owner"] : ["prepare", ...Array(10).fill("sample")];
  for (const [index, phase] of phases.entries()) {
    const args = [script, kind, String(count)];
    const snapshot = join(root, "database-work");
    const sampleRoot = join(root, `database-sample-${index}`);
    if (layer === "database") {
      args.push(phase === "sample" ? sampleRoot : snapshot, phase);
      if (phase === "sample") args.push(snapshot);
      if (process.argv.includes("--churn")) args.push("churn");
    } else if (process.argv.includes("--churn")) args.push("churn");
    const stdout = openSync(join(root, `${layer}.jsonl`), "a");
    const stderr = openSync(join(root, `${layer}.stderr.log`), "a");
    try {
      await runScaleLayerCase(layer, {
        name: `${layer}-${kind}-${count}-${phase}`,
        command: process.execPath,
        args,
        cwd: repo,
        stdout,
        stderr,
        emit,
      });
    } finally {
      closeSync(stdout);
      closeSync(stderr);
    }
  }
};

// Only paths that start the compiled runtime measure it, so only they need it built and record its identity.
const emitArtifact = (emit: (data: object) => void) => {
  if (!existsSync(PACKAGED_BINARY_PATH)) throw new Error("Build the compiled binary separately before benchmarking");
  emit({
    phase: "artifact",
    version: execFileSync(PACKAGED_BINARY_PATH, ["--version"], { encoding: "utf8" }).trim(),
    sha256: createHash("sha256").update(readFileSync(PACKAGED_BINARY_PATH)).digest("hex"),
  });
};

const runPreparation = async (
  preparation: string,
  root: string,
  home: string | undefined,
  kind: Workload,
  emit: (data: object) => void,
) => {
  const stdout = openSync(join(root, "preparation.jsonl"), "a");
  const stderr = openSync(join(root, "preparation.stderr.log"), "a");
  try {
    const run = await runBenchmarkCase({
      name: preparation,
      preparation: true,
      command: process.execPath,
      args: [
        join(import.meta.dirname, "storage-scale-prepare.ts"),
        preparation,
        join(root, "fixture"),
        home ? resolve(home) : "",
        kind,
        String(process.argv.includes("--churn")),
      ],
      stdout,
      stderr,
      containerFilters: home
        ? [configuredContainer(home)?.containerId].filter((id) => id !== undefined).map((id) => `id=${id}`)
        : [],
      emit,
    });
    if (!run.complete)
      throw new Error(`Preparation ${run.status}; partial fixture is invalid and retained for diagnosis`);
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
};

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// The sync service outlives this command, so it runs detached, not under a case supervisor.
// It records its process before preparing, so an interrupted preparation can still be stopped.
const prepareSyncService = async (root: string, home: string, emit: (data: object) => void) => {
  const path = scaleSyncServicePath(home);
  if (existsSync(path)) throw new Error("A sync service is recorded for this home; stop it with --stop-sync first");
  const stdout = openSync(join(root, "sync-service.jsonl"), "a");
  const stderr = openSync(join(root, "sync-service.stderr.log"), "a");
  const started = performance.now();
  const child = spawn(process.execPath, [join(import.meta.dirname, "storage-scale-sync-service.ts"), home], {
    detached: true,
    stdio: ["ignore", stdout, stderr],
    env: process.env,
  });
  closeSync(stdout);
  closeSync(stderr);
  let exited: number | null | undefined;
  child.once("exit", (code, signal) => {
    exited = code ?? (signal ? -1 : null);
  });
  const interrupt = () => child.kill("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  emit({ phase: "sync-preparation-start", pid: child.pid, acceptedTiming: false });
  try {
    while (!existsSync(path) || readScaleSyncServiceState(home) !== "ready") {
      if (exited !== undefined) throw new Error(`Sync service exited with ${exited}; see sync-service.stderr.log`);
      await Bun.sleep(250);
    }
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
  child.unref();
  emit({
    phase: "sync-preparation-end",
    pid: child.pid,
    durationMs: performance.now() - started,
    acceptedTiming: false,
  });
};

// A stopped service has stopped its devices and removed the second device's home.
const stopSyncService = async (home: string, emit: (data: object) => void) => {
  const path = scaleSyncServicePath(home);
  if (!existsSync(path)) throw new Error("No sync service is recorded for this home");
  const { pid } = JSON.parse(readFileSync(path, "utf8")) as { pid: number };
  if (running(pid)) process.kill(pid, "SIGTERM");
  while (running(pid)) await Bun.sleep(100);
  rmSync(path, { force: true });
  emit({ phase: "sync-service-stopped", pid });
};

export const runScaleDiagnostic = async () => {
  if (process.argv.includes("--help")) {
    console.log(`Diagnostic storage scale baseline (not a required release check).
  --fixture rich|small --output <directory> --emit-fixture
  --fixture rich|small --output <directory> --home <disposable-directory> --seed [--churn]
  --fixture rich|small --output <directory> --home <seeded-directory> --measure --profile native|renderer
  Add --container-config <runtime.json> for isolated native|renderer|runtime|combined profiles.
  --operation <name> --background <name> select complete ten-cold/ten-warm shards; --sync uses the sync service.
  --fixture rich|small --output <directory> --home <seeded-directory> --prepare-sync | --stop-sync
    Start or stop the sync service: a relay and a second device that downloaded the whole fixture.
  --fixture rich|small --output <directory> --layer sync|database --rows 1000|10000|100000
  Every heavy command also requires --timing-owner <acknowledged-window-owner.json>.

Full fixtures and sample counts are fixed; the approved operation ceiling is 1,250 ms.
Database fixture preparation and copying
finish before a fresh sample worker starts its external 60-second cap. Build separately.
Sync shards attach to the prepared sync service, so initial upload, download and extension
installation stay outside their 60-second cap. Timeout is incomplete failure.
Layer measurements are not user-visible acceptance. Runtime quota profiles require isolated runtime control;
unsupported controls and missing phase evidence remain explicit coverage failures. See performance reference 0005.`);
    return;
  }
  const kind = option("--fixture") as Workload;
  const output = option("--output");
  if (!output || !["rich", "small"].includes(kind)) throw new Error("Pass --fixture rich|small and --output");
  const root = resolve(output);
  mkdirSync(root, { recursive: true });
  const emit = (data: object) => appendFileSync(join(root, "results.jsonl"), `${JSON.stringify(data)}\n`);
  const timingOwner = option("--timing-owner");
  if (!timingOwner) throw new Error("Pass --timing-owner from an acknowledged exclusive timing window");
  const finishWindow = enterMeasurementWindow(timingOwner, emit);
  try {
    emit({
      phase: "environment",
      command: process.argv,
      at: new Date().toISOString(),
      platform: platform(),
      os: release(),
      architecture: arch(),
      cpus: cpus(),
      totalMemory: totalmem(),
      freeMemory: freemem(),
      bun: Bun.version,
      commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", timeout: 1_000 }).trim(),
      powerMode: "unrecorded",
      physicalLowerSpecEvidence: "unavailable",
      limits: process.resourceUsage(),
      contract,
    });
    const layer = option("--layer");
    if (layer) {
      await runLayer(kind, root, layer, emit);
      emit({ phase: "coverage", layer, passed: false, failures: ["layer-measurement-is-not-full-acceptance"] });
      process.exitCode = 1;
      return;
    }
    const home = option("--home");
    if (!home && !process.argv.includes("--emit-fixture")) throw new Error("Pass a disposable --home");
    const containerConfig = option("--container-config");
    if (containerConfig) process.env.PSTDIO_SCALE_CONTAINER_CONFIG = resolve(containerConfig);
    if (home && process.argv.includes("--prepare-sync")) return await prepareSyncService(root, resolve(home), emit);
    if (home && process.argv.includes("--stop-sync")) return await stopSyncService(resolve(home), emit);
    const preparation = ["--emit-fixture", "--seed", "--refresh-source", "--verify-fixture"].find((flag) =>
      process.argv.includes(flag),
    );
    if (preparation) {
      if (preparation !== "--emit-fixture") emitArtifact(emit);
      await runPreparation(preparation, root, home, kind, emit);
      return;
    }
    if (!home) throw new Error("Pass a disposable --home");
    emitArtifact(emit);
    const profile = option("--profile", "native") as Profile;
    if (!(profile in contract.profiles)) throw new Error("Unknown CPU profile");
    const container = configuredContainer(home);
    if (contract.profiles[profile].runtimeCpus !== null && !container) {
      emit({
        phase: "coverage",
        profile,
        passed: false,
        failures: ["aggregate-runtime-quota-unavailable-in-native-driver"],
      });
      process.exitCode = 1;
      return;
    }
    await sampleScaleRuntime(home, root, kind, profile, emit, {
      operation: option("--operation"),
      background: option("--background"),
      sync: process.argv.includes("--sync"),
    });
    process.exitCode = 1;
  } finally {
    finishWindow();
  }
};

if (import.meta.main)
  runScaleDiagnostic().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
