import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { link, lstat, open, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Transaction } from "@electric-sql/pglite";
import type { Json } from "pstdio-sync-contracts";
import { decodeProjectionValue } from "../services/extension-storage/record-projection-codec";
import { flushDirectory } from "./pglite-home-recovery";

type Occurrence = { projectId: string; timeline: string; scheduledFor: string; status: string };
type Totals = {
  activity: number;
  runs: number;
  occurrences: number;
  interrupted: Map<string, number>;
  latest: Map<string, Occurrence>;
};
const statuses = new Set(["started", "completed", "skipped", "failed"]);

// The run ID retains the original timeline after a schedule is renamed. The current
// display identity can differ, and moving the cursor could dispatch the same run twice.
const occurrence = (row: { project_id: string; record_id: string; value: Json }, totals: Totals) => {
  const value = decodeProjectionValue(row.value);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Missing legacy schedule occurrence");
  const { runId, scheduledFor, status, scheduleId, deviceId } = value;
  const projectId = row.project_id;
  const identity = JSON.parse(row.record_id.slice(4));
  if (
    !Array.isArray(identity) ||
    identity.length !== 3 ||
    identity[0] !== projectId ||
    typeof identity[1] !== "string" ||
    !identity[1] ||
    runId !== row.record_id ||
    identity[2] !== scheduledFor ||
    typeof scheduledFor !== "string" ||
    new Date(scheduledFor).toISOString() !== scheduledFor ||
    typeof status !== "string" ||
    !statuses.has(status) ||
    typeof scheduleId !== "string" ||
    typeof deviceId !== "string"
  )
    throw new Error("Invalid legacy schedule occurrence");
  const timeline: string = identity[1];
  const key = JSON.stringify([projectId, timeline]);
  const prior = totals.latest.get(key);
  if (!prior || prior.scheduledFor < scheduledFor)
    totals.latest.set(key, { projectId, timeline, scheduledFor, status });
  totals.occurrences++;
  return JSON.stringify({ ...value, projectId, timeline });
};

async function* pages<T>(tx: Transaction, query: string) {
  await tx.exec(`DECLARE archive_input NO SCROLL CURSOR FOR ${query}`);
  for (;;) {
    const { rows } = await tx.query<T>("FETCH FORWARD 16 FROM archive_input");
    yield* rows;
    if (rows.length < 16) break;
  }
  await tx.exec("CLOSE archive_input");
}
const verifyScheduleCursor = (id: string, value: Json) => {
  const key = id.startsWith('["cursor",') ? JSON.parse(id) : null;
  const through = decodeProjectionValue(value);
  if (
    !Array.isArray(key) ||
    key.length !== 2 ||
    typeof key[1] !== "string" ||
    !key[1] ||
    typeof through !== "string" ||
    !Number.isFinite(Date.parse(through)) ||
    new Date(through).toISOString() !== through
  )
    throw new Error("Unrecognized legacy schedule record");
  // The old poll time may be later than the last actual occurrence. Keep
  // the claim and its status in schedule_cursors, not the last poll time.
};

async function* runs(tx: Transaction, totals: Totals) {
  const query = "SELECT project_id,status,row_to_json(r)::text AS line FROM public.automation_runs r ORDER BY id";
  for await (const row of pages<{ project_id: string; status: string; line: string }>(tx, query)) {
    if (row.status === "queued" || row.status === "running")
      totals.interrupted.set(row.project_id, (totals.interrupted.get(row.project_id) ?? 0) + 1);
    totals.runs++;
    yield row.line;
  }
  const schedules = `SELECT o.project_id,r.record_id,r.value FROM public.records r JOIN public.owners o ON o.id=r.owner_id
   WHERE o.extension_id='pstdio.automation-runs' AND NOT r.deleted
   ORDER BY o.project_id,r.record_id`;
  for await (const row of pages<{ project_id: string; record_id: string; value: Json }>(tx, schedules)) {
    if (row.record_id.startsWith("run:")) yield occurrence(row, totals);
    else verifyScheduleCursor(row.record_id, row.value);
  }
}
async function* activity(tx: Transaction, totals: Totals) {
  for await (const row of pages<{ line: string }>(
    tx,
    "SELECT row_to_json(e)::text AS line FROM public.activity_events e ORDER BY id",
  )) {
    totals.activity++;
    yield row.line;
  }
}

const existing = async (path: string) => {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (info && !info.isFile()) throw new Error("Unrecognized SQLite history archive");
  return !!info;
};
const verify = async (path: string, expected: string) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest("hex") !== expected) throw new Error("SQLite history verification failed");
};

// Under the legacy home lock only. A crash may leave an incomplete temporary file.
// Never truncate a previously published backup, even when it fails verification.
const archive = async (folder: string, name: string, lines: AsyncIterable<string>) => {
  const path = join(folder, name);
  const temporary = `${path}.partial`;
  if (await existing(temporary)) await rm(temporary);
  const file = (await existing(path)) ? undefined : await open(temporary, "wx", 0o600);
  const hash = createHash("sha256");
  try {
    try {
      let buffer = "";
      for await (const line of lines) {
        const entry = `${line}\n`;
        hash.update(entry);
        if (!file) continue;
        buffer += entry;
        if (buffer.length >= 65536) {
          await file.writeFile(buffer);
          buffer = "";
        }
      }
      if (buffer) await file!.writeFile(buffer);
      await file?.sync();
    } finally {
      await file?.close();
    }
    const digest = hash.digest("hex");
    await verify(file ? temporary : path, digest);
    if (file) {
      await link(temporary, path);
      await flushDirectory(folder);
    }
    return digest;
  } finally {
    if (file) await rm(temporary, { force: true });
  }
};

const updateCursors = (db: Database, totals: Totals) => {
  const read = db.query<{ occurrence: string; status: string }, [string, string]>(
    "SELECT occurrence,status FROM schedule_cursors WHERE project_id=? AND schedule_id=?",
  );
  const insert = db.query(
    "INSERT INTO schedule_cursors(project_id,schedule_id,occurrence,status,at) VALUES (?,?,?,?,?)",
  );
  db.transaction(() => {
    for (const { projectId, timeline, scheduledFor, status } of totals.latest.values()) {
      if (!read.get(projectId, timeline)) insert.run(projectId, timeline, scheduledFor, status, scheduledFor);
      const stored = read.get(projectId, timeline);
      if (stored?.occurrence !== scheduledFor || stored.status !== status)
        throw new Error("Schedule cursor verification failed");
    }
    if (db.query("SELECT count(*) FROM schedule_cursors").values()[0]?.[0] !== totals.latest.size)
      throw new Error("Schedule cursor count mismatch");
  })();
};

export const stageLegacyHistory = async (tx: Transaction, db: Database, backup: string) => {
  const unsupported = await tx.query(`SELECT 1 FROM owners o WHERE o.extension_id='pstdio.automation-runs' AND (
    o.joined OR EXISTS (SELECT 1 FROM operations op WHERE op.owner_id=o.id AND op.envelope IS NOT NULL AND op.settled_epoch IS NULL)
    OR EXISTS (SELECT 1 FROM asset_transfers a WHERE a.owner_id=o.id)
    OR EXISTS (SELECT 1 FROM records r WHERE r.owner_id=o.id AND (r.revision IS NULL OR r.asset IS NOT NULL
      OR r.shared IS NOT NULL OR r.native_sources <> '{}'::jsonb))) LIMIT 1`);
  if (unsupported.rows.length) throw new Error("Unsupported legacy schedule owner state");
  const totals: Totals = { activity: 0, runs: 0, occurrences: 0, latest: new Map(), interrupted: new Map() };
  const runsSha256 = await archive(backup, "automation-runs.jsonl", runs(tx, totals));
  const activitySha256 = await archive(backup, "activity-events.jsonl", activity(tx, totals));
  updateCursors(db, totals);
  return {
    activity: totals.activity,
    runs: totals.runs,
    occurrences: totals.occurrences,
    cursors: totals.latest.size,
    interrupted: [...totals.interrupted].map(([projectId, count]) => ({ projectId, count })),
    runsSha256,
    activitySha256,
  };
};
