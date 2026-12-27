import { statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { closeBackendWorkers } from "./backend-process/backend-workers";
import { loadExtensionPackage } from "./loader";
import { stopExtensionPreparation } from "./preparation-client";
import {
  acceptPreparedRevision,
  preparedRevisionState,
  prepareExtensionRevision,
  readAcceptedRevision,
  runsOnThisHost,
} from "./prepared-revision";

export interface PreparedHostObservation {
  host: { executable: string; executableMtimeMs: number; bunVersion: string; bunRevision: string };
  phases: { name: string; elapsedMs: number; state: "completed" | "failed" }[];
  acceptedBefore?: { id: string; host: string; runnable: boolean } | null;
  prepared?: { id: string; host: string; entryPath: string };
  upgraded?: { id: string; host: string; entryPath: string; version: string };
  artifact?: { ino: number; mtimeMs: number; size: number };
  value?: unknown;
  error?: string;
}

// This entry runs only in a test-owned host, with its own executable and app home.
const observation: PreparedHostObservation = {
  host: {
    executable: process.execPath,
    executableMtimeMs: statSync(process.execPath).mtimeMs,
    bunVersion: Bun.version,
    bunRevision: Bun.revision,
  },
  phases: [],
};
const phase = async <T>(name: string, run: () => Promise<T>) => {
  const started = performance.now();
  const context = { pid: process.pid, name, startedAt: new Date().toISOString() };
  console.log(`PSTDIO_PREPARED_HOST_PHASE ${JSON.stringify({ ...context, state: "started" })}`);
  let state: "completed" | "failed" = "failed";
  try {
    const value = await run();
    state = "completed";
    return value;
  } finally {
    const result = { name, elapsedMs: performance.now() - started, state };
    observation.phases.push(result);
    console.log(`PSTDIO_PREPARED_HOST_PHASE ${JSON.stringify({ ...context, ...result })}`);
  }
};

try {
  const source = process.argv[2]!;
  const accepted = await phase("read-accepted", () => readAcceptedRevision(source));
  observation.acceptedBefore = accepted
    ? { id: accepted.id, host: accepted.host, runnable: runsOnThisHost(accepted) }
    : null;
  // A replaced host must recover the last adopted inputs through the loader.
  // Preparing from the mutable source here would hide stale bundle execution.
  const selected = accepted ?? (await phase("prepare", () => prepareExtensionRevision(source)));
  if (!accepted) await phase("accept", () => acceptPreparedRevision(source, selected));
  const diagnostics: never[] = [];
  const loaded = await phase("load", () =>
    loadExtensionPackage({ path: source }, diagnostics, { preparedRevision: selected }),
  );
  const prepared = loaded?.preparedRevision;
  if (!loaded || !prepared || diagnostics.length) throw new Error(JSON.stringify(diagnostics));
  if (!runsOnThisHost(prepared) || (await readAcceptedRevision(source))?.id !== prepared.id) {
    throw new Error("Loaded revision is not accepted for this host");
  }
  observation.prepared = { id: prepared.id, host: prepared.host, entryPath: prepared.entryPath };
  observation.value = await phase("execute", async () => loaded.definition.commands![0].run({} as never, {}));
  const artifact = statSync(prepared.entryPath);
  observation.artifact = { ino: artifact.ino, mtimeMs: artifact.mtimeMs, size: artifact.size };

  const executableCopy = process.argv[3];
  if (executableCopy) {
    await phase("upgrade", async () => {
      // The desktop updates in place while the host stays alive. The next worker
      // starts after the update and must still recognize the accepted revision.
      await stopExtensionPreparation();
      const stamp = statSync(executableCopy);
      utimesSync(executableCopy, stamp.atime, new Date(stamp.mtimeMs + 2000));
      const manifest = Bun.file(join(source, "package.json"));
      await Bun.write(manifest, JSON.stringify({ ...(await manifest.json()), version: "1.0.1" }));
      const next = await prepareExtensionRevision(source);
      await acceptPreparedRevision(source, next, { expectedState: preparedRevisionState(prepared) });
      const current = await readAcceptedRevision(source);
      if (!current || current.id !== next.id) throw new Error("Host did not accept the upgraded revision");
      observation.upgraded = {
        id: current.id,
        host: current.host,
        entryPath: current.entryPath,
        version: current.manifest.version,
      };
    });
  }
} catch (error) {
  observation.error = String(error);
  process.exitCode = 1;
} finally {
  try {
    await phase("stop-workers", () => Promise.all([stopExtensionPreparation(), closeBackendWorkers()]));
  } catch (error) {
    observation.error = String(error);
    process.exitCode = 1;
  }
  console.log(`PSTDIO_PREPARED_HOST_OBSERVATION ${JSON.stringify(observation)}`);
}
