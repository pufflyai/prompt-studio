/** Temporary PS-1476 qualification only. Remove after retaining its JSON and raw samples. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { arch, cpus, platform, release, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { between, type Change, flatten, type JsonObject, LocalOrderer, openStore, Replica } from "pstdio-records";
import { createTransportFixture, startRelay } from "pstdio-relay/testing";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createLiveConnection } from "pstdio-sync/relay";
import { RelayTransport } from "../src/relay-transport";

const workload = {
  items: 100_000,
  active: 10_000,
  extensions: 30,
  streams: 1,
  links: 5,
  size: "small",
  samples: 200,
  chunk: 500,
} as const;
const kind = (extension: number) => `x${String(extension).padStart(2, "0")}/item`;
const schema = Object.fromEntries(
  Array.from({ length: workload.extensions }, (_, index) => [
    kind(index),
    { indexes: [["status", "updatedAt"], ["updatedAt"]], refs: "links" },
  ]),
);
const weights = Array.from({ length: workload.extensions }, (_, index) => 1 / (index + 1) ** 1.2);
const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
let cumulativeWeight = 0;
const cumulative = weights.map((weight) => {
  cumulativeWeight += weight / weightTotal;
  return cumulativeWeight;
});
const pick = (random: number) => {
  const index = cumulative.findIndex((weight) => random < weight);
  return index < 0 ? workload.extensions - 1 : index;
};
const rng = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};
const idsBy: string[][] = Array.from({ length: workload.extensions }, () => []);
const activeBy: string[][] = Array.from({ length: workload.extensions }, () => []);

/** Exact streams.ts assignment and workload.ts small data; streams.ts omits the 50 project rows. */
function* assigned() {
  const random = rng(42);
  const assignment = rng(11);
  const words =
    "alpha beta gamma delta sync relay record ticket board query index window merge order device offline online latency storage cursor field".split(
      " ",
    );
  const sentence = (count: number) =>
    Array.from({ length: count }, () => words[Math.floor(random() * words.length)]).join(" ");
  const ticketId = (index: number) => `t_${index.toString(36).padStart(6, "0")}`;
  let position: string | null = null;
  let batch: Change[] = [];
  for (let index = 0; index < workload.items; index++) {
    const id = ticketId(index);
    const project = `p_${index % 50}`;
    position = between(position, null, "seed", index);
    const links: JsonObject = { [`project:${project}`]: true };
    for (let link = 0; link < workload.links; link++)
      links[`relates:${ticketId(Math.floor(random() * workload.items))}`] = true;
    const value: JsonObject = {
      title: `${sentence(4)} #${index}`,
      status: index < workload.active ? ["todo", "doing", "done"][index % 3] : "archived",
      priority: Math.floor(random() * 4),
      assignee: `user${Math.floor(random() * 40)}`,
      project,
      pos: position,
      updatedAt: 1_700_000_000_000 + index * 1000,
      tags: { [words[index % words.length]]: true },
      labels: [words[(index * 7) % words.length]],
      links,
    };
    const extension = pick(assignment());
    idsBy[extension].push(id);
    if (value.status !== "archived") activeBy[extension].push(id);
    batch.push({ id, kind: kind(extension), set: flatten(value) });
    if (batch.length === workload.chunk) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

type Fixture = ReturnType<typeof createTransportFixture>;
type Context = Awaited<ReturnType<Fixture["context"]>>;
type Access = { token: string; expiresAt: string };
interface Device {
  replica: Replica;
  access: () => Promise<Access>;
  connection?: AbortController;
  live?: ReturnType<typeof createLiveConnection>;
  link?: RelayTransport;
}
interface Baseline {
  sha256: string;
  sequence: number;
  epoch: number;
  manifest: string;
}
interface HttpObservation {
  method: string;
  path: string;
  atMs: number;
  elapsedMs?: number;
  status?: number;
  error?: string;
}
const started = performance.now();
const lifetime = new AbortController();
const devices: Device[] = [];
const phases: Record<string, unknown>[] = [];
const http: HttpObservation[] = [];
const bootstrap: Record<string, unknown>[] = [];
const visibility: { sample: number; extension: number; id: string; ms: number }[] = [];
const snapshots: Record<string, unknown>[] = [];
const errors: Record<string, unknown>[] = [];
const cleanupErrors: Record<string, unknown>[] = [];
let fixture: Fixture | undefined;
let context: Context | undefined;
let relay: ReturnType<typeof startRelay> | undefined;
let proxy: ReturnType<typeof latencyProxy> | undefined;
let directory: string | undefined;
let phaseName = "initializing";
let seedMs: number | undefined;
let foundMs: number | undefined;
let baseline: Baseline | undefined;
let inFlight = 0;
let peakInFlight = 0;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const phase = (name: string, detail: Record<string, unknown> = {}) => {
  phaseName = name;
  const event = { name, elapsedMs: performance.now() - started, rssBytes: process.memoryUsage().rss, ...detail };
  phases.push(event);
  console.error(JSON.stringify({ syncDiagnostic: event }));
};
const fail = (error: unknown) => {
  errors.push({ phase: phaseName, message: message(error) });
  if (!lifetime.signal.aborted) lifetime.abort(error ?? new Error("Relay reported a failure"));
};
const interrupt = (signal: string) => lifetime.abort(new Error(`Interrupted by ${signal}`));
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);

function latencyProxy(origin: string) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const target = new URL(request.url);
      const observation: HttpObservation = {
        method: request.method,
        path: target.pathname,
        atMs: performance.now() - started,
      };
      http.push(observation);
      peakInFlight = Math.max(peakInFlight, ++inFlight);
      const at = performance.now();
      const signal = AbortSignal.any([request.signal, lifetime.signal]);
      try {
        await delay(25, undefined, { signal });
        const response = await fetch(`${origin}${target.pathname}${target.search}`, {
          method: request.method,
          headers: request.headers,
          body: request.body,
          signal,
          redirect: "manual",
        });
        await delay(25, undefined, { signal });
        observation.status = response.status;
        return new Response(response.body, { status: response.status, headers: response.headers });
      } catch (error) {
        observation.error = message(error);
        throw error;
      } finally {
        observation.elapsedMs = performance.now() - at;
        inFlight--;
      }
    },
  });
}

const fingerprint = (label: string, device: Device, index: number) => {
  const hash = createHash("sha256");
  let records = 0;
  for (const record of device.replica.store.scanAll()) {
    hash.update(
      JSON.stringify([
        record.id,
        record.kind,
        Object.entries(flatten(record.val)).sort(([a], [b]) => a.localeCompare(b)),
        record.deleted,
      ]),
    );
    hash.update("\n");
    records++;
  }
  const snapshot = {
    label,
    device: index,
    records,
    visible: device.replica.store.count(),
    sha256: hash.digest("hex"),
    pending: device.replica.pendingCount(),
    sequence: device.replica.meta().appliedSeq,
    incomplete: device.replica.meta().quarantined.length,
  };
  snapshots.push(snapshot);
  return snapshot;
};

const complete = (device: Device, expected?: Baseline) => {
  const replica = device.replica;
  const meta = replica.meta();
  const headMatches = expected
    ? meta.appliedSeq === expected.sequence && meta.epoch === expected.epoch && meta.manifest === expected.manifest
    : meta.epoch > 0 && meta.manifest !== null && meta.appliedSeq === meta.manifestUpTo;
  return (
    replica.online &&
    meta.joined &&
    headMatches &&
    !meta.quarantined.length &&
    replica.pendingCount() === 0 &&
    replica.store.count() === workload.items
  );
};
const waitComplete = async (device: Device, expected?: Baseline) => {
  // Observing readiness must not reconnect or force a fresh empty replica to adopt on a second attempt.
  while (!complete(device, expected)) {
    lifetime.signal.throwIfAborted();
    await delay(5, undefined, { signal: lifetime.signal });
  }
  await device.replica.store.durable();
};

const createDevice = async () => {
  lifetime.signal.throwIfAborted();
  const id = crypto.randomUUID();
  const grant = await context!.manager.registerDevice({
    accountId: context!.scope.accountId,
    deviceId: id,
    name: "PS-1476 diagnostic",
    platform: "linux",
  });
  let access: Access | undefined;
  let renewing: Promise<Access> | undefined;
  const readAccess = async () => {
    if (access && Date.now() < Date.parse(access.expiresAt)) return access;
    renewing ??= context!.issue(grant.token);
    try {
      access = await renewing;
      return access;
    } finally {
      renewing = undefined;
    }
  };
  const store = openStore({ dir: join(directory!, id), schema });
  const device: Device = { replica: new Replica({ store, device: id, schema }), access: readAccess };
  devices.push(device);
  return device;
};
const connect = async (device: Device, origin: string) => {
  device.connection?.abort();
  device.live?.close();
  await device.link?.disconnect();
  device.connection = new AbortController();
  const signal = AbortSignal.any([lifetime.signal, device.connection.signal]);
  device.live = createLiveConnection({
    protocolVersion: 3,
    origin: relay!.url.origin,
    projectId: context!.scope.workbenchId,
    access: device.access,
    signal,
    onError: fail,
  });
  device.link = new RelayTransport(device.replica, {
    origin,
    space: space!,
    access: device.access,
    signal,
    live: device.live,
    compact: false,
    onError: fail,
  });
  await device.link.connect();
  await device.replica.store.durable();
  lifetime.signal.throwIfAborted();
};
let space: Awaited<ReturnType<typeof createSyncSpace>> | undefined;
const seen = (device: Device, id: string, title: string) =>
  new Promise<void>((resolve, reject) => {
    lifetime.signal.throwIfAborted();
    const cleanup = () => {
      off();
      lifetime.signal.removeEventListener("abort", aborted);
    };
    const aborted = () => {
      cleanup();
      reject(lifetime.signal.reason);
    };
    const off = device.replica.on(() => {
      if (device.replica.store.get(id)?.val.title === title) {
        cleanup();
        resolve();
      }
    });
    lifetime.signal.addEventListener("abort", aborted, { once: true });
  });
const statistics = (raw: number[]) => {
  const sorted = [...raw].sort((a, b) => a - b);
  return {
    samples: raw.length,
    p50Ms: sorted[Math.floor(sorted.length * 0.5)] ?? null,
    p95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? null,
    maxMs: sorted.at(-1) ?? null,
  };
};
const cleanup = async (label: string, work: () => unknown) => {
  try {
    await work();
  } catch (error) {
    cleanupErrors.push({ label, message: message(error) });
  }
};

try {
  directory = await mkdtemp(join(tmpdir(), "ps1476-sync-"));
  fixture = createTransportFixture();
  await fixture.initialize();
  context = await fixture.context({ accessLifetimeSeconds: 300 });
  relay = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  space = await createSyncSpace({
    projectId: context.scope.workbenchId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") }],
  });
  const source = await createDevice();
  source.replica.orderer = new LocalOrderer();
  phase("seed");
  let at = performance.now();
  let seeded = 0;
  for (const changes of assigned()) {
    lifetime.signal.throwIfAborted();
    source.replica.save(changes);
    await source.replica.store.durable();
    seeded += changes.length;
    if (seeded % 10_000 === 0) phase("seed", { records: seeded });
  }
  seedMs = performance.now() - at;
  const seededFingerprint = fingerprint("seeded", source, 0);
  phase("found");
  at = performance.now();
  await connect(source, relay.url.origin);
  await waitComplete(source);
  await source.link!.synchronize();
  await waitComplete(source);
  const founded = fingerprint("founded", source, 0);
  if (founded.sha256 !== seededFingerprint.sha256)
    throw new Error("Founded replica fingerprint differs from the seeded fixture");
  const head = source.replica.meta();
  baseline = {
    sha256: seededFingerprint.sha256,
    sequence: head.appliedSeq,
    epoch: head.epoch,
    manifest: head.manifest!,
  };
  foundMs = performance.now() - at;
  proxy = latencyProxy(relay.url.origin);
  for (let index = 1; index < 3; index++) {
    phase("bootstrap", { device: index, httpRttMs: 50 });
    at = performance.now();
    const observation: Record<string, unknown> = { device: index, ms: null, httpRttMs: 50, verified: false };
    bootstrap.push(observation);
    try {
      const device = await createDevice();
      await connect(device, proxy.url.origin);
      observation.transportAdmissionMs = performance.now() - at;
      await waitComplete(device, baseline);
      observation.dataReadyMs = performance.now() - at;
      await device.link!.synchronize();
      await waitComplete(device, baseline);
      const verification = fingerprint("bootstrap", device, index);
      observation.verification = verification;
      if (verification.sha256 !== baseline.sha256)
        throw new Error("Bootstrap fingerprint differs from the full seeded fixture");
      observation.verified = true;
      observation.ms = performance.now() - at;
    } finally {
      observation.elapsedMs = performance.now() - at;
    }
  }
  phase("visibility-direct");
  for (const device of devices) {
    await connect(device, relay.url.origin);
    await waitComplete(device, baseline);
    await device.link!.synchronize();
    await waitComplete(device, baseline);
  }
  const random = rng(5);
  for (let index = 0; index < workload.samples; index++) {
    const extension = pick(random());
    const pool = activeBy[extension].length ? activeBy[extension] : idsBy[extension];
    const id = pool[Math.floor(random() * pool.length)];
    const title = `remote ${index}`;
    at = performance.now();
    const observed = Promise.all(devices.slice(1).map((device) => seen(device, id, title)));
    void observed.catch(() => {});
    source.replica.save([{ id, kind: kind(extension), set: { "/title": title } }]);
    await observed;
    const sample = { sample: index, extension, id, ms: performance.now() - at };
    visibility.push(sample);
    console.error(JSON.stringify({ syncVisibility: sample }));
  }
  await Promise.all(devices.map((device) => device.link!.synchronize()));
  for (const [index, device] of devices.entries()) fingerprint("final", device, index);
} catch (error) {
  fail(error);
  process.exitCode = 1;
} finally {
  phase("cleanup");
  lifetime.abort(new Error("Diagnostic finished"));
  for (const device of devices) {
    device.connection?.abort();
    device.live?.close();
  }
  await Promise.all(devices.map((device, index) => cleanup(`transport-${index}`, () => device.link?.disconnect())));
  if (proxy) await cleanup("latency-proxy", () => proxy!.stop(true));
  if (relay) await cleanup("relay", () => relay!.stop(true));
  for (const [index, device] of devices.entries()) await cleanup(`store-${index}`, () => device.replica.store.close());
  if (context) await cleanup("context", () => context!.close());
  if (fixture) await cleanup("fixture", () => fixture!.close());
  if (directory) await cleanup("directory", () => rm(directory!, { recursive: true, force: true }));
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
  if (cleanupErrors.length) process.exitCode = 1;
  const resourceUsage = process.resourceUsage();
  const final = snapshots.filter((snapshot) => snapshot.label === "final");
  console.log(
    `SYNC_DIAGNOSTIC ${JSON.stringify({
      qualification: "temporary observations; no performance assertions",
      workload,
      reference: {
        source: "sync-lab/bench/streams.ts + bench/workload.ts",
        seed: 42,
        assignmentSeed: 11,
        visibilitySeed: 5,
        share: "1/(extension+1)^1.2",
        skippedProjectRows: 50,
        seedCommit: "500-record durable groups; safe groupCommit enabled",
        liveProtocolVersion: 3,
        dataReadyBoundary: "matches reference Workspace.open completion before window/fingerprint verification",
      },
      runtime: {
        bun: Bun.version,
        sqlite: process.versions.sqlite,
        platform: platform(),
        arch: arch(),
        kernel: release(),
        cpus: cpus().length,
        cpu: cpus()[0]?.model,
        memoryBytes: totalmem(),
        revision: Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
        scriptSha256: createHash("sha256")
          .update(readFileSync(import.meta.path))
          .digest("hex"),
      },
      elapsedMs: performance.now() - started,
      seedMs,
      foundMs,
      baseline,
      bootstrapTiming:
        "creation + initial connect + durable complete head/manifest/100k rows + real catch-up drain + full fingerprint verification; readiness polling issues no requests or reconnects",
      recordsPerExtension: idsBy.map((ids) => ids.length),
      activePerExtension: activeBy.map((ids) => ids.length),
      bootstrap,
      visibility: { httpRttMs: 0, raw: visibility, statistics: statistics(visibility.map((sample) => sample.ms)) },
      snapshots,
      finalCountsExpected:
        final.length === 3 &&
        final.every(
          (snapshot) =>
            snapshot.records === workload.items &&
            snapshot.visible === workload.items &&
            snapshot.pending === 0 &&
            snapshot.incomplete === 0,
        ),
      finalFingerprintsEqual: final.length === 3 && new Set(final.map((snapshot) => snapshot.sha256)).size === 1,
      peakRssKiB: resourceUsage.maxRSS,
      peakRssBytes: resourceUsage.maxRSS * 1024,
      rssBytes: process.memoryUsage().rss,
      resourceUsage,
      httpProxy: { requestDelayMs: 25, responseDelayMs: 25, live: "direct real relay", peakInFlight, raw: http },
      phases,
      errors,
      cleanupErrors,
    })}`,
  );
}
