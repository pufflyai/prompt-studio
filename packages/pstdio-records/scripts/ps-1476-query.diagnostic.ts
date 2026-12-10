// Temporary PS-1476 qualification; removed after CI evidence is collected.
import { flatten } from "../src/core/paths";
import { between } from "../src/core/positions";
import { textEdit } from "../src/core/text";
import type { Change, JsonObject } from "../src/core/types";

export interface WorkloadSpec {
  /** Total tickets. */
  items: number;
  /** Tickets that are not archived (the live-queried set). */
  active: number;
  /** Extra `relates` links per ticket. */
  links: number;
  size: "small" | "large";
  seed?: number;
}

/** Deterministic PRNG so every variant gets the same data. */
export function rng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  "alpha beta gamma delta sync relay record ticket board query index window merge order device offline online latency storage cursor field".split(
    " ",
  );
const STATUSES = ["todo", "doing", "done"];
const PEOPLE = Array.from({ length: 40 }, (_, i) => `user${i}`);

export const ticketId = (i: number) => `t_${i.toString(36).padStart(6, "0")}`;
export const projectId = (i: number) => `p_${i}`;

export function* seedChanges(w: WorkloadSpec, chunk = 500): Generator<Change[]> {
  const r = rng(w.seed);
  const sentence = (n: number) => Array.from({ length: n }, () => WORDS[Math.floor(r() * WORDS.length)]).join(" ");
  const projects = 50;
  yield Array.from({ length: projects }, (_, i) => ({
    id: projectId(i),
    kind: "fixture/project",
    set: { "/name": `Project ${i}` },
  }));
  let batch: Change[] = [];
  let pos: string | null = null;
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < w.items; i++) {
    const id = ticketId(i);
    const project = projectId(i % projects);
    pos = between(pos, null, "seed", i);
    const links: JsonObject = { [`project:${project}`]: true };
    for (let k = 0; k < w.links; k++) links[`relates:${ticketId(Math.floor(r() * w.items))}`] = true;
    const val: JsonObject = {
      title: `${sentence(4)} #${i}`,
      status: i < w.active ? STATUSES[i % 3] : "archived",
      priority: Math.floor(r() * 4),
      assignee: PEOPLE[Math.floor(r() * PEOPLE.length)],
      project,
      pos,
      updatedAt: t0 + i * 1000,
      tags: { [WORDS[i % WORDS.length]]: true },
      labels: [WORDS[(i * 7) % WORDS.length]],
      links,
    };
    if (w.size === "large") {
      val.extra = {
        notes: sentence(400),
        meta: Object.fromEntries(Array.from({ length: 40 }, (_, k) => [`f${k}`, sentence(8)])),
      };
    }
    const change: Change = { id, kind: "fixture/ticket", set: flatten(val) };
    if (w.size === "large") change.text = { "/description": textEdit(undefined, sentence(300)) };
    batch.push(change);
    if (batch.length >= chunk) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { arch, cpus, platform, release, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import type { Cursor, Schema } from "../src/core/types";
import { LocalOrderer, Replica } from "../src/engine/replica";
import { openStore } from "../src/store/store";

const schema: Schema = {
  "fixture/ticket": {
    indexes: [["status", "updatedAt"], ["assignee", "updatedAt"], ["project", "pos"], ["updatedAt"]],
    text: ["/description"],
    refs: "links",
  },
  "fixture/project": { indexes: [["name"]] },
  "fixture/note": { indexes: [["updatedAt"]], text: ["/body"], refs: "links" },
};
const pct = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: sorted[Math.floor(sorted.length * 0.5)],
    p95: sorted[Math.floor(sorted.length * 0.95)],
    p99: sorted[Math.floor(sorted.length * 0.99)],
    max: sorted.at(-1),
    rawMs: values,
  };
};
const used = (dir: string) =>
  readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const path = join(dir, entry.name);
    return sum + (entry.isDirectory() ? used(path) : statSync(path).blocks * 512);
  }, 0);
const runtime = {
  bun: Bun.version,
  versions: process.versions,
  platform: platform(),
  arch: arch(),
  kernel: release(),
  cpus: cpus().length,
  cpuModel: cpus()[0]?.model,
  totalMemory: totalmem(),
};
const spec =
  Bun.argv[2] === "reopen"
    ? JSON.parse(Bun.argv[4])
    : {
        items: 100000,
        active: Bun.argv[2] === "baseline" ? 10000 : 100000,
        links: 5,
        size: Bun.argv[2] === "baseline" ? "small" : "large",
        seed: 42,
      };
if (Bun.argv[2] === "reopen") {
  const started = performance.now();
  const store = openStore({ dir: Bun.argv[3], schema });
  new Replica({ store, device: "fixture", schema });
  const coldReopenMs = performance.now() - started;
  const firstStarted = performance.now();
  store.query({
    kind: "fixture/ticket",
    where: { status: "todo" },
    orderBy: "updatedAt",
    desc: true,
    limit: 50,
    count: true,
  });
  const firstCountedWindowMs = performance.now() - firstStarted;
  const random = rng(7);
  const sample = (run: () => unknown) => {
    // Same query warmup and sampling method as sync-lab bench/run.ts.
    for (let index = 0; index < 20; index++) run();
    const values: number[] = [];
    for (let index = 0; index < 300; index++) {
      const at = performance.now();
      run();
      values.push(performance.now() - at);
    }
    return pct(values);
  };
  let cursor: Cursor | undefined;
  const query = {
    firstPage: sample(() =>
      store.query({
        kind: "fixture/ticket",
        where: { status: ["todo", "doing", "done"][Math.floor(random() * 3)] },
        orderBy: "updatedAt",
        desc: true,
        limit: 50,
        count: true,
      }),
    ),
    deepOffset: sample(() =>
      store.query({
        kind: "fixture/ticket",
        where: { status: "todo" },
        orderBy: "updatedAt",
        desc: true,
        offset: Math.floor(spec.active / 3 / 2),
        limit: 50,
      }),
    ),
    cursorPage: sample(() => {
      const result = store.query({
        kind: "fixture/ticket",
        where: { status: "todo" },
        orderBy: "updatedAt",
        desc: true,
        limit: 50,
        after: cursor,
      });
      const last = result.rows.at(-1);
      cursor = last ? [last.val.updatedAt, last.id] : undefined;
    }),
    byAssignee: sample(() =>
      store.query({
        kind: "fixture/ticket",
        where: { assignee: `user${Math.floor(random() * 40)}` },
        orderBy: "updatedAt",
        desc: true,
        limit: 50,
        count: true,
      }),
    ),
    handOrdered: sample(() =>
      store.query({
        kind: "fixture/ticket",
        where: { project: `p_${Math.floor(random() * 50)}` },
        orderBy: "pos",
        limit: 50,
      }),
    ),
    pointGet: sample(() => store.get(ticketId(Math.floor(random() * spec.active)), "fixture/ticket")),
    linksOut: sample(() => store.refs(ticketId(Math.floor(random() * spec.active)), "out")),
    linksIn: sample(() => store.refs(ticketId(Math.floor(random() * spec.active)), "in")),
  };
  const counted = store.idx.db.query(
    `SELECT count(*) AS n FROM items WHERE kind='fixture/ticket' AND vdel=0 AND json_extract(val, '$."status"')='todo'`,
  );
  const profile = {
    rowsOnly: sample(() =>
      store.query({ kind: "fixture/ticket", where: { status: "todo" }, orderBy: "updatedAt", desc: true, limit: 50 }),
    ),
    countOnly: sample(() => counted.get()),
  };
  console.log(
    JSON.stringify({
      profile,
      coldReopenMs,
      firstCountedWindowMs,
      rows: store.count(),
      tickets: store.count("fixture/ticket"),
      query,
      queryRss: process.memoryUsage().rss,
    }),
  );
  store.close();
} else {
  const root = mkdtempSync(join(tmpdir(), "records-phase1-diagnostic-"));
  const store = openStore({ dir: root, schema });
  const replica = new Replica({ store, device: "fixture", schema });
  replica.orderer = new LocalOrderer();
  const started = performance.now();
  let seedResult: unknown;
  try {
    let seeded = 0;
    for (const changes of seedChanges(spec, 500)) {
      replica.save(changes);
      seeded += changes.length;
      if (seeded % 10000 === 50)
        console.error("seed-progress", seeded, performance.now() - started, process.memoryUsage().rss);
    }
    await store.durable();
    seedResult = {
      ms: performance.now() - started,
      rss: process.memoryUsage().rss,
      resourceUsage: process.resourceUsage(),
      rows: store.count(),
      tickets: store.count("fixture/ticket"),
    };
    store.checkpoint();
  } finally {
    store.close();
  }
  try {
    const allocatedBytes = used(root);
    const dbBytes = statSync(join(root, "state.db")).size;
    const child = Bun.spawn([process.execPath, import.meta.path, "reopen", root, JSON.stringify(spec)], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const reopened = await new Response(child.stdout).json();
    const stderr = await new Response(child.stderr).text();
    if (await child.exited) throw new Error(stderr);
    console.log(
      JSON.stringify({
        diagnostic: spec.size === "small" ? "original100k-small-active10k" : "strict100k-large-active100k",
        fixture: spec,
        chunk: 500,
        projectRows: 50,
        groupCommit: true,
        seedDurability: "one same-tick group exactly as sync-lab saveAll loop",
        coldMethod: "fresh Bun process, database open plus Replica construction; OS page cache not purged",
        queryMethod:
          "all8 sync-lab query shapes,20warmups/300samples; counted firstPage+byAssignee; original last-row cursor wrap; all raw observations retained",
        runtime,
        sourceRevision: Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
        seed: seedResult,
        allocatedBytes,
        dbBytes,
        ...reopened,
      }),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
