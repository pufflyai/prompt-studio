import { Database } from "bun:sqlite";
import assert from "node:assert/strict";
import { access, lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  createLegacyDb,
  openClosedDocumentStorage,
  readClosedDocumentText,
  restoreLegacy,
} from "pst-db-migration/tools";
import type { StackApi } from "pst-scripts/testing";
import * as Y from "yjs";
import savedQuota from "./fixtures/home-quota-047.json";
import type { ProjectUpgradeInput } from "./project-upgrade-fixture";

const historical = "pstdio.pstdio-home";
const canonical = "pstdio.home";

// A released 0.47 record writer authored these two disjoint synthetic quota samples in
// separate Home streams. Seed the original operations and receipts. The observation date
// is beyond the retention cutoff so opening Home cannot legitimately expire the samples.
const loadSavedQuota = async (db: PGlite, project: string, owners: string[]) => {
  const tables = [
    "storage_documents",
    "storage_record_projections",
    "storage_ordered_owners",
    "storage_ordered_operations",
    "storage_ordered_records",
    "storage_current_records",
    "storage_ordered_receipts",
  ] as const;
  await db.transaction(async (tx) => {
    // Home's hourly read may already have initialized an empty journal on the released host.
    // Seed only an unused stream. The three empty rows are the defaults produced by records.list().
    for (const table of [
      "storage_current_records",
      "storage_ordered_records",
      "storage_ordered_operations",
      "storage_ordered_receipts",
    ]) {
      const existing = await tx.query(
        `SELECT 1 FROM ${table} WHERE workbench_id = $1 AND extension_id = ANY($2::text[]) LIMIT 1`,
        [project, owners],
      );
      assert.equal(existing.rows.length, 0, "Expected an unused synthetic Home journal");
    }
    const emptyRows = [
      [
        "storage_documents",
        "document_id = 'records' AND revision = 0 AND folded_revision = 0 AND state = decode('0000', 'hex')",
      ],
      ["storage_record_projections", "document_id = 'records' AND revision = 0 AND live_count = 0"],
      [
        "storage_ordered_owners",
        "epoch IS NULL AND NOT joined AND NOT skipped AND after = 0 AND through = 0 AND pending_bytes = 0 AND state_id IS NULL AND state_bytes = 0 AND receipt_root IS NULL",
      ],
    ] as const;
    for (const [table, empty] of emptyRows) {
      await tx.query(`DELETE FROM ${table} WHERE workbench_id = $1 AND extension_id = ANY($2::text[]) AND ${empty}`, [
        project,
        owners,
      ]);
    }
    for (const table of tables) {
      const columns = Object.keys(savedQuota[table][0]!)
        .filter((name) => name !== "local_sequence")
        .map((name) => `"${name}"`)
        .join(", ");
      // Only the released columns are inserted. Newer baseline columns keep their defaults.
      await tx.query(
        `INSERT INTO ${table} (workbench_id, ${columns})
         SELECT $1, ${columns} FROM jsonb_populate_recordset(NULL::${table}, $2::jsonb)`,
        [project, JSON.stringify(savedQuota[table].filter((row) => owners.includes(row.extension_id)))],
      );
    }
  });
};

const quotaJournalSql = (table: string, numeric: boolean, consolidated: boolean) => {
  if (consolidated)
    return {
      from: `operations t JOIN owners o ON t.owner_id=o.id${table === "storage_ordered_receipts" ? " CROSS JOIN LATERAL jsonb_each(t.receipt) fact(key,value)" : ""}`,
      address: "o.project_id=$1 AND o.extension_id=$2",
      retained:
        table === "storage_ordered_receipts"
          ? `jsonb_build_object('extension_id',o.extension_id,'operation_id',t.operation_id,'epoch',fact.key,
        'admission_fingerprint',fact.value->>'admissionFingerprint','state',fact.value->>'state',
        'indexed',(fact.value->>'indexed')::boolean)`
          : "(to_jsonb(t)-'owner_id'-'touches'-'receipt_epoch'-'receipt'-'receipt_indexed') || jsonb_build_object('extension_id',o.extension_id)",
    };
  if (numeric)
    return {
      from: `${table} t JOIN owners o ON t.owner_id=o.id`,
      address: "o.project_id=$1 AND o.extension_id=$2",
      retained: "(to_jsonb(t)-'owner_id') || jsonb_build_object('extension_id',o.extension_id)",
    };
  return { from: `${table} t`, address: "t.workbench_id=$1 AND t.extension_id=$2", retained: "to_jsonb(t)" };
};

const assertSavedQuota = async (db: PGlite, project: string, owners: string[], migrated: boolean) => {
  const {
    rows: [layout],
  } = await db.query<{ numeric: boolean; documents: boolean; consolidated: boolean; records: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='storage_ordered_operations' AND column_name='owner_id') AS numeric, to_regclass('public.records') IS NOT NULL AS records, to_regclass('public.operations') IS NOT NULL AS consolidated, EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='storage_current_records' AND column_name='owner_id') AS documents`);
  for (const sample of savedQuota.storage_current_records.filter((row) => owners.includes(row.extension_id))) {
    const owner = migrated ? canonical : sample.extension_id;
    let query =
      "SELECT value FROM storage_current_records WHERE workbench_id=$1 AND extension_id=$2 AND record_id=$3 AND NOT deleted";
    if (layout!.documents)
      query =
        "SELECT value FROM storage_current_records WHERE owner_id=(SELECT id FROM owners WHERE project_id=$1 AND extension_id=$2) AND record_id=$3 AND NOT deleted";
    if (layout!.records)
      query =
        "SELECT value FROM records WHERE owner_id=(SELECT id FROM owners WHERE project_id=$1 AND extension_id=$2) AND record_id=$3 AND NOT deleted AND revision IS NOT NULL";
    const { rows } = await db.query<{ value: unknown }>(query, [project, owner, sample.record_id]);
    assert.deepEqual(
      rows.map((row) => row.value),
      [sample.value],
      "Home must retain each saved quota observation",
    );
    for (const table of ["storage_ordered_operations", "storage_ordered_receipts"] as const) {
      for (const entry of savedQuota[table].filter((row) => row.extension_id === sample.extension_id)) {
        // local_sequence is assigned by the receiving database on insert.
        const data = { ...entry, extension_id: owner };
        const { from, address, retained } = quotaJournalSql(table, layout!.numeric, layout!.consolidated);
        if (layout!.consolidated) {
          const remaining = await db.query(`SELECT 1 FROM ${from} WHERE ${address} AND t.operation_id = $3`, [
            project,
            owner,
            entry.operation_id,
          ]);
          assert.equal(remaining.rows.length, 0, "The legacy quota save still has journal history");
          continue;
        }
        const matches = await db.query(
          `SELECT 1 FROM ${from} WHERE ${address} AND t.operation_id = $3 AND (${retained}) @> ($4::jsonb - 'local_sequence')`,
          [project, owner, entry.operation_id, JSON.stringify(data)],
        );
        assert.equal(matches.rows.length, 1, `Home lost or changed ${table} for ${sample.record_id}`);
      }
    }
  }
};

const quotaSample = (owner: string) => {
  const sample = savedQuota.storage_current_records.find((row) => row.extension_id === owner);
  const operation = savedQuota.storage_ordered_operations.find((row) => row.extension_id === owner);
  assert(sample && operation, `No quota fixture for ${owner}`);
  return { sample, operationId: operation.operation_id };
};

const readCurrentQuota = async (db: PGlite, project: string, owner: string) => {
  const { sample, operationId } = quotaSample(owner);
  const { rows } = await db.query<{
    value: unknown;
    operation: Record<string, unknown>;
    receiptState: string | null;
  }>(
    `SELECT r.value, to_jsonb(t) - 'owner_id' AS operation, t.receipt->t.settled_epoch->>'state' AS "receiptState"
       FROM owners o
       JOIN records r ON r.owner_id = o.id AND r.record_id = $3 AND NOT r.deleted AND r.revision IS NOT NULL
       JOIN operations t ON t.owner_id = o.id AND t.operation_id = $4
      WHERE o.project_id = $1 AND o.extension_id = $2`,
    [project, owner, sample.record_id, operationId],
  );
  assert.equal(rows.length, 1, "Home must retain the saved quota observation and its operation");
  const { value, operation, receiptState } = rows[0]!;
  assert.deepEqual(value, sample.value, "Home changed the saved quota observation");
  assert.equal(receiptState, "accepted", "Home lost the accepted quota receipt");
  return operation;
};

const enabledHomeSources = async (db: PGlite, project: string) => {
  const {
    rows: [schema],
  } = await db.query<{ current: boolean; projects: boolean }>(
    "SELECT to_regclass('public.extensions') IS NOT NULL AS current, to_regclass('public.project_extensions') IS NOT NULL AS projects",
  );
  const sourceTable = schema!.current ? "extensions" : "installed_extension_sources";
  const membership = schema!.projects ? "project_extensions" : "extension_instances";
  const sourceRef = schema!.projects ? "extension_ref" : "installed_extension_id";
  const projectRef = schema!.projects ? "project_id" : "scope_id";
  return db.query<{ extension_id: string }>(
    `SELECT DISTINCT s.extension_id FROM ${sourceTable} s JOIN ${membership} i ON i.${sourceRef} = s.id WHERE i.${projectRef} = $1 AND i.enabled AND s.extension_id IN ($2, $3)`,
    [project, historical, canonical],
  );
};

type ClosedStorage = ReturnType<typeof openClosedDocumentStorage>;

interface HomeHistory {
  owner: string;
  currentQuota?: Record<string, unknown>;
}

const seedCurrentQuota = async (db: PGlite, storage: ClosedStorage, project: string, owner: string) => {
  const { sample, operationId } = quotaSample(owner);
  const records = storage.open({ owner: { workbenchId: project, extensionId: owner } }).records;
  const outcome = await records.commit({
    operationId,
    edits: [{ recordId: sample.record_id, replace: sample.value }],
  });
  assert.equal(outcome.state, "saved-locally", "Expected a settled local Home quota observation");
  return readCurrentQuota(db, project, owner);
};

const checkQuotaHistory = async (
  db: PGlite,
  project: string,
  owners: string[],
  conflicted: boolean,
  storage?: ClosedStorage,
  before?: HomeHistory,
) => {
  if (storage) return seedCurrentQuota(db, storage, project, owners[0]!);
  if (before?.currentQuota) {
    assert.deepEqual(
      await readCurrentQuota(db, project, canonical),
      before.currentQuota,
      "Home changed the saved quota operation or receipt",
    );
    return;
  }
  if (!before) await loadSavedQuota(db, project, owners);
  await assertSavedQuota(db, project, owners, Boolean(before && !conflicted));
};

const seedDocumentText = async (
  db: PGlite,
  storage: ClosedStorage | undefined,
  project: string,
  extension: string,
  fileId: string,
  content: string,
) => {
  if (storage) {
    await storage.openTextDocument({ owner: { workbenchId: project, extensionId: extension }, fileId }).save(content);
    return;
  }
  const document = new Y.Doc();
  try {
    document.getText("content").insert(0, content);
    await db.query(
      "INSERT INTO storage_documents (workbench_id, extension_id, document_id, state, revision) VALUES ($1, $2, $3, $4, 1)",
      [project, extension, JSON.stringify(["text-file", fileId]), Y.encodeStateAsUpdate(document)],
    );
  } finally {
    document.destroy();
  }
};

// Keep the released PostgreSQL assertions for both layouts. Read the
// candidate without running admission or modifying the stopped profile.
// The reverse transfer checks every field against the in-memory copy.
async function openHistory(path: string, before?: HomeHistory) {
  if ((await lstat(path)).isFile()) {
    assert(before, "Expected to seed the published PGlite baseline");
    const source = new Database(path, { readonly: true });
    try {
      assert.deepEqual(source.query("PRAGMA integrity_check").values(), [["ok"]]);
      assert.deepEqual(source.query("PRAGMA foreign_key_check").values(), []);
      const target = await createLegacyDb({ path: ":memory:" });
      try {
        await restoreLegacy(source, target.pglite);
        return { db: target.pglite, close: () => target.close() };
      } catch (error) {
        await target.close();
        throw error;
      }
    } finally {
      source.close();
    }
  }
  await access(join(path, "PG_VERSION"));
  const icu = join(dirname(require.resolve("@electric-sql/pglite-icu-full")), "icu.76.tgz");
  const db = new PGlite(path, { database: "template1", username: "postgres", icuDataDir: Bun.file(icu) });
  return { db, close: () => db.close() };
}

// Open only the stopped disposable profile. The candidate must run the migrations itself.
export const checkHomeHistory = async (input: ProjectUpgradeInput, project: string, before?: HomeHistory) => {
  const path = join(input.home, "pstdio.db");
  const { db, close } = await openHistory(path, before);
  try {
    const source = await enabledHomeSources(db, project);
    assert.equal(source.rows.length, 1, "Expected one enabled Home identity in the upgrade fixture");
    const owner = before?.owner ?? source.rows[0]!.extension_id;
    const conflicted = input.profile === "conflicted";
    const owners = conflicted ? [historical, canonical] : [owner];
    if (before && !conflicted)
      assert.equal(source.rows[0]!.extension_id, canonical, "Home must use its active identity");

    const { rows } = await db.query<{ current: boolean }>(
      "SELECT to_regclass('public.operations') IS NOT NULL AS current",
    );
    const storage = !before && rows[0]!.current ? openClosedDocumentStorage(db, path) : undefined;

    const currentQuota =
      input.profile === "active"
        ? undefined
        : await checkQuotaHistory(db, project, owners, conflicted, storage, before);

    for (const [index, original] of owners.entries()) {
      const fileId = `upgrade-home-${index}`;
      const content = `Saved Home history ${index} — résumé`;
      if (before) {
        const key = JSON.stringify(["text-file", fileId]);
        const saved = await readClosedDocumentText(
          db,
          path,
          { workbenchId: project, extensionId: conflicted ? original : canonical },
          key,
        );
        assert.equal(saved, content, `Home changed ${key}`);
      } else await seedDocumentText(db, storage, project, original, fileId, content);
    }
    await storage?.flushStatistics();
    return { owner, currentQuota };
  } finally {
    await close();
  }
};

export const assertHomeOpens = async (api: StackApi, project: string) => {
  const home = await api.command<{ project: { id: string } }>(project, "pstdio.home.command.read");
  assert.equal(home.project.id, project, "Home must open the upgraded project");
};

// A profile already containing two independent ordered streams is a separate recovery case.
// The release must identify the conflict and preserve both originals through the failed upgrade.
export const assertHomeConflict = async (api: StackApi, project: string) => {
  const path = `/projects/${project}/extensions`;
  const { extensions } = await api.get<{
    extensions: { id: string; extensionId: string; enabled: boolean; lastError?: { code?: string } }[];
  }>(path);
  const home = extensions.find((tool) => tool.enabled && [historical, canonical].includes(tool.extensionId));
  assert(home, "The original Home instance is missing");
  if (home.lastError?.code === "extension_identity_conflict") return;

  const upgrade = `${path}/${home.id}/upgrade`;
  const failure = await api.post(upgrade, {}).catch((error: unknown) => error);
  assert(failure instanceof Error, "Home upgraded despite conflicting histories");
  const conflict = /extension.identity.conflict/i;
  if (conflict.test(failure.message)) return;

  // A local Home installation requires choosing the published provider before identity migration runs.
  const prefix = `POST ${upgrade}: HTTP 409 `;
  assert(failure.message.startsWith(prefix), failure.message);
  assert.equal(JSON.parse(failure.message.slice(prefix.length)).code, "extension_upgrade_needs_review");
  const { review } = await api.post<{ review: { id: string; revision: string; separateLocalProvider: boolean } }>(
    `${upgrade}-review`,
    { action: "begin" },
  );
  assert.equal(review.separateLocalProvider, true);
  await assert.rejects(
    api.post(`${upgrade}-review`, {
      action: "apply",
      id: review.id,
      revision: review.revision,
      resolutions: [],
      usePublished: true,
    }),
    conflict,
  );
};
