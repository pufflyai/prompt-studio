import { createHash } from "node:crypto";
import { lstat, opendir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Transaction } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import type { DbClient } from "./connection.pglite";
import { prepareUpgradeSnapshot } from "./upgrade-snapshot";

// The December 13 prerelease could accept tasks whose execution depended on a
// native file. Never let restart recovery dispatch those tasks without it.
export const stopInstructionDispatches = async (tx: Transaction) => {
  await tx.exec(`
    -- Claimed finishing entries reconcile saved output without launching another task.
    DELETE FROM session_queue_entries q WHERE q.session_id IN (SELECT session_id FROM session_instruction_files)
      AND (q.dispatch_started_at IS NULL OR NOT EXISTS (
        SELECT 1 FROM session_submissions r WHERE r.session_id=q.session_id AND r.queue_position=q.queue_position
        AND r.status LIKE 'finishing%'));
    UPDATE session_submissions r SET status='failed', exit_cause='worker_lost'
      WHERE r.session_id IN (SELECT session_id FROM session_instruction_files)
        AND (r.status IN ('queued','running','awaiting-input') OR (r.status LIKE 'finishing%' AND NOT EXISTS (
          SELECT 1 FROM session_queue_entries q WHERE q.session_id=r.session_id AND q.queue_position=r.queue_position)));
    UPDATE sessions SET status='failed', last_request_ended=now(), updated_at=now()
      WHERE id IN (SELECT session_id FROM session_instruction_files)
        AND status IN ('queued','in_progress','awaiting_input');
    -- A synced record may reuse the only copy without creating another transfer.
    -- Return these candidates to ordinary reachability checks, including recovery points.
    UPDATE asset_transfers SET expected=expected - 'sessionInstruction' - 'retainedSessionAsset'
      WHERE expected ?| ARRAY['sessionInstruction','retainedSessionAsset'];
  `);
};

const segment = (id: unknown) => {
  if (typeof id !== "string" || !id) throw new Error("Missing retired instruction identity.");
  return Buffer.from(id).toString("base64url");
};

async function directory(root: string, ...segments: string[]) {
  let path = root;
  for (const part of segments) {
    path = join(path, part);
    const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!stat) return;
    if (!stat.isDirectory()) throw new Error("Expected an ordinary instruction storage directory.");
  }
  return path;
}

async function removeTransfer(root: string, project: string, row: Record<string, unknown>) {
  const owner = await directory(root, "asset-bytes", project, segment(row.extensionId));
  if (!owner) return;
  const transfers = await directory(owner, "transfers");
  if (transfers) await rm(join(transfers, segment(row.operationId)), { force: true });
  if (row.removeVersion !== true || typeof row.digest !== "string" || !/^[a-f0-9]{64}$/.test(row.digest)) return;
  const versions = await directory(owner, "versions");
  if (versions) await rm(join(versions, segment(row.digest)), { force: true });
}

// Invalid or inaccessible legacy files must never prevent unrelated projects
// opening. Keep corrupt input in place and avoid logging its private contents.
const warnCleanup = () =>
  console.warn("Could not remove a retired instruction file. Check host storage permissions and paths.");

async function replayReceipt(db: DbClient, root: string, project: string, filename: string) {
  const { projectId, rows } = JSON.parse(await readFile(filename, "utf8"));
  if (segment(projectId) !== project || !Array.isArray(rows) || rows.length > 64)
    throw new Error("Invalid instruction deletion receipt.");
  const live = await db.execute(sql`SELECT 1 FROM projects WHERE id=${projectId}`);
  if (!live.rows.length) {
    for (const row of rows) await removeTransfer(root, project, row);
  }
}

// A committed project deletion can leave only an authority-scoped receipt.
async function finishDeletions(db: DbClient, path: string, root: string) {
  const authority = createHash("sha256").update(`database:${path}`).digest("hex");
  const receipts = await directory(root, "instruction-asset-removals", authority);
  if (!receipts) return;
  for await (const project of await opendir(receipts)) {
    if (!project.isDirectory()) continue;
    const folder = join(receipts, project.name);
    for await (const entry of await opendir(folder)) {
      if (!entry.isFile() || !/^\d+\.json$/.test(entry.name)) continue;
      const filename = join(folder, entry.name);
      await replayReceipt(db, root, project.name, filename)
        .then(() => rm(filename))
        .catch(warnCleanup);
    }
  }
}

export const prepareInstructionRetirement = async (db: DbClient, path: string, root: string) => {
  if (path === ":memory:") return;
  await finishDeletions(db, path, root).catch(warnCleanup);
  // The pending queue can be the only copy of a manual follow-up or steering
  // request. Save it outside dispatch before removing the instruction binding.
  const queue = await prepareUpgradeSnapshot(
    db,
    path,
    {
      table: "session_instruction_files",
      name: "session-instruction-queue",
      archive: "session-instruction-queue",
      keys: ["queue_position"],
      select: sql`SELECT q.* FROM session_queue_entries q JOIN session_instruction_files i USING (session_id)
        WHERE q.dispatch_started_at IS NULL OR NOT EXISTS (
          SELECT 1 FROM session_submissions r WHERE r.session_id=q.session_id AND r.queue_position=q.queue_position
            AND r.status LIKE 'finishing%')`,
    },
    async () => {},
  );
  // Delete materialized copies only after commit. The snapshot survives a crash.
  const files = await prepareUpgradeSnapshot(
    db,
    path,
    {
      table: "session_instruction_files",
      name: "session-instructions",
      keys: ["session_id"],
      select: sql`SELECT i.session_id, s.project_id FROM session_instruction_files i
        JOIN sessions s ON s.id=i.session_id WHERE s.project_id IS NOT NULL`,
    },
    async (row) => {
      const cache = await directory(
        root,
        "session-instructions",
        segment(row.project_id),
        segment(row.session_id),
      ).catch(warnCleanup);
      if (cache) await rm(cache, { recursive: true, force: true }).catch(warnCleanup);
    },
  );
  return async () => {
    await queue?.complete();
    await files?.();
  };
};
