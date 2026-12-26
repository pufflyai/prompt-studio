import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { engineFile, flushDirectory } from "./pglite-home-recovery";
import { acquirePgliteLock } from "./pglite-lock";
import { durable, info, inventory, manifest, mirrorEvidence, roots, sha256 } from "./sqlite-upgrade-clone";

const engine = JSON.stringify({ format: 1, engine: "sqlite", baseline: "0.50" });
const marker = ".pstdio-sqlite-home-v1";
const fence = "pstdio.db.lock/sqlite-upgrade.json";
type Commit = {
  format: 1;
  source: string;
  startedAt: number;
  release: string;
  original: string;
  core: string;
  records: string | null;
  inbox?: string;
  work: string;
};
const hash = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const parseCommit = (c: Commit) => {
  if (
    !c ||
    c.format !== 1 ||
    typeof c.source !== "string" ||
    !Number.isSafeInteger(c.startedAt) ||
    c.startedAt < 0 ||
    typeof c.release !== "string" ||
    !hash(c.original) ||
    !hash(c.core) ||
    (c.inbox !== undefined && !hash(c.inbox)) ||
    (c.records !== null && !hash(c.records)) ||
    typeof c.work !== "string"
  )
    throw new Error("Invalid SQLite switch identity");
  return c;
};
type Input = Pick<Commit, "startedAt" | "release"> & { home: string };
export type SwitchPhase =
  | "copying"
  | "resuming"
  | "verified"
  | "committed"
  | "moved-database"
  | "backed-up"
  | "installed-core"
  | "installed-records"
  | "cleaned"
  | "ready";
type Progress = (phase: SwitchPhase) => void;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const directory = async (path: string) => {
  const entry = await info(path);
  if (!entry?.isDirectory()) throw new Error("Missing or invalid SQLite switch directory");
  return `${entry.dev}:${entry.ino}`;
};
const regular = async (path: string) => {
  const entry = await info(path);
  if (!entry?.isFile() || entry.nlink !== 1) throw new Error("Missing or invalid SQLite switch file");
  return entry;
};
const read = async (path: string) => {
  await regular(path);
  return readFile(path, "utf8");
};
const move = async (from: string, to: string) => {
  if (await info(to)) throw new Error("SQLite upgrade destination is occupied");
  await rename(from, to);
  await flushDirectory(dirname(to));
  await flushDirectory(dirname(from));
};
const put = async (backup: string, path: string, value: string) => {
  if (await info(path)) {
    if ((await read(path)) !== value) throw new Error("SQLite switch marker changed");
    return;
  }
  const temporary = join(backup, `publish-${randomUUID()}`);
  await durable(temporary, value);
  await move(temporary, path);
};

const instructions = `# Restoring the previous Prompt Studio database

Stop Prompt Studio and all background hosts before restoring. Keep a separate copy of the complete home, including storage, records, account data and upgrade/since-upgrade.jsonl. Do not mix files from different devices or backups.

1. With the app stopped, move app.db, all app.db sidecars, records, .pstdio-engine.json, .pstdio-sqlite-home-v1 and upgrade out of the home into a separate recovery directory. Preserve the entire records tree, including document files.
2. Copy the original pstdio.db directory and every pstdio.db- sidecar directory in this backup into their original positions in the home. Keep the backup intact. Leave the existing storage directory in place.
3. Move pstdio.db.lock/sqlite-upgrade.json into the recovery directory last. Keep the lock directory, its sqlite-format.active subdirectory and the lock database. Install the previous release and reopen the same home with the experimental SQLite flag unset.

The original database excludes changes made after conversion. The temporary record edit log is retained for up to 30 days. Contact support before restoring if you need to recover those edits. Restoring does not replay new sessions or other device database changes. This backup contains no connection secret files. Credentials moved to a system keychain may require signing in again.
`;

const paths = async (home: string, startedAt: number) => {
  if (!Number.isSafeInteger(startedAt) || startedAt < 0) throw new Error("Invalid SQLite switch identity");
  const backup = join(home, "backups", `sqlite-upgrade-${startedAt}`);
  const staged = join(home, "upgrade/staged");
  for (const folder of [dirname(backup), backup, dirname(staged), staged]) await directory(folder);
  return { backup, staged };
};
const recordsHash = async (root: string) => {
  if (!(await info(join(root, "records")))) return null;
  await directory(join(root, "records"));
  return digest(await manifest(root, "records", "1", await inventory(root, ["records"], false)));
};
const onlyLocation = async (from: string, to: string, name: string) => {
  const source = await info(join(from, name));
  const target = await info(join(to, name));
  if (Boolean(source) === Boolean(target)) throw new Error("Ambiguous SQLite switch location");
  return source ? from : to;
};
const verifyOriginal = async (home: string, backup: string, commit: Commit) => {
  const saved = await read(join(backup, "backup.json"));
  if (digest(saved) !== commit.original || (await read(join(backup, "done"))) !== commit.original)
    throw new Error("SQLite backup changed");
  const folders: string[] = [];
  const files: { path: string; bytes: number; sha256: string }[] = [];
  const moves: string[] = [];
  for (const root of roots) {
    if (!(await info(join(home, root))) && !(await info(join(backup, root)))) continue;
    const base = await onlyLocation(home, backup, root);
    const tree = await inventory(base, [root], root === "pstdio.db");
    folders.push(...tree.folders);
    for (const entry of tree.files) files.push({ ...entry, sha256: await sha256(join(base, entry.path)) });
    if (base === home) moves.push(root);
  }
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const mirrors = await mirrorEvidence(home);
  if (JSON.stringify({ source: home, release: commit.release, bytes, folders, files, mirrors }) !== saved)
    throw new Error("Original SQLite upgrade input changed");
  return moves;
};
const verifyHome = async (home: string) => {
  for (const name of await readdir(home)) {
    if (
      name.startsWith("pstdio.db") &&
      !roots.includes(name) &&
      ![
        "pstdio.db.lock",
        "pstdio.db.lock.sqlite",
        "pstdio.db.lock.sqlite-journal",
        "pstdio.db-migration-exports",
      ].includes(name)
    )
      throw new Error("Unknown legacy database sidecar");
    if (name.startsWith("app.db") && name !== "app.db") throw new Error("SQLite database sidecar already exists");
  }
};

const inboxFolder = "pstdio.db-migration-exports";
const inboxFile = "notifications.jsonl";
const inboxDigest = async (base: string) => {
  const folder = join(base, inboxFolder);
  if (!(await info(folder))) return;
  await directory(folder);
  const path = join(folder, inboxFile);
  if (!(await info(path))) return;
  await regular(path);
  return sha256(path);
};

// The PGlite migration exports the inbox beside the clone. Promote only that private
// archive before removing the clone, including on restart after an interrupted move.
const promoteInbox = async (home: string, work: string, expected: string) => {
  const installed = await inboxDigest(home);
  if (installed === expected) return;
  if (installed || (await inboxDigest(work)) !== expected) throw new Error("SQLite upgrade inbox export changed");
  const folder = join(home, inboxFolder);
  if (!(await info(folder))) {
    await mkdir(folder, { mode: 0o700 });
    await flushDirectory(home);
  }
  await move(join(work, inboxFolder, inboxFile), join(folder, inboxFile));
};

const finish = async (home: string, commit: Commit, progress?: Progress) => {
  const { backup, staged } = await paths(home, commit.startedAt);
  await verifyHome(home);
  const core = await onlyLocation(staged, home, "app.db");
  await regular(join(core, "app.db"));
  if ((await sha256(join(core, "app.db"))) !== commit.core) throw new Error("Verified SQLite core changed");
  const records = commit.records ? await onlyLocation(staged, home, "records") : staged;
  if ((await recordsHash(records)) !== commit.records || (!commit.records && (await info(join(home, "records")))))
    throw new Error("Verified SQLite records changed");
  const moves = await verifyOriginal(home, backup, commit);
  for (const root of moves) {
    await move(join(home, root), join(backup, root));
    if (root === "pstdio.db") progress?.("moved-database");
  }
  progress?.("backed-up");
  if (core === staged) await move(join(staged, "app.db"), join(home, "app.db"));
  progress?.("installed-core");
  if (commit.records && records === staged) await move(join(staged, "records"), join(home, "records"));
  progress?.("installed-records");
  const work = join(backup, "work");
  if (await info(work)) {
    if ((await directory(work)) !== commit.work) throw new Error("SQLite upgrade clone changed");
    if (commit.inbox) await promoteInbox(home, work, commit.inbox);
    await rm(work, { recursive: true });
    await flushDirectory(backup);
  }
  await put(backup, join(home, engineFile), engine);
  progress?.("cleaned");
  // The matching home marker is installed last. Neither engine admits a partial switch.
  const ready = join(staged, marker);
  await directory(ready);
  if ((await readdir(ready)).length) throw new Error("Invalid staged SQLite home marker");
  await move(ready, join(home, marker));
  progress?.("ready");
};

// Called after closing both staged databases and the legacy clone, while the
// original writer lock still covers the entire verification and publication.
export const commitSqliteSwitch = async (input: Input, progress?: Progress) => {
  const home = await realpath(input.home);
  const { backup, staged } = await paths(home, input.startedAt);
  await verifyHome(home);
  for (const name of [engineFile, marker, "records", "app.db", fence]) {
    if (await info(join(home, name))) throw new Error("SQLite switch destination is occupied");
  }
  for (const root of roots) if (await info(join(backup, root))) throw new Error("Backup destination is occupied");
  const wal = join(staged, "app.db-wal");
  if ((await info(wal)) && (await regular(wal)).size) throw new Error("SQLite core was not checkpointed");
  const core = join(staged, "app.db");
  await regular(core);
  const inbox = await inboxDigest(join(backup, "work"));
  if (inbox) {
    const installed = await inboxDigest(home);
    if (installed && installed !== inbox) throw new Error("SQLite upgrade inbox export destination is occupied");
  }
  const commit = parseCommit({
    inbox,
    format: 1,
    source: home,
    startedAt: input.startedAt,
    release: input.release,
    original: await read(join(backup, "done")),
    core: await sha256(core),
    records: await recordsHash(staged),
    work: await directory(join(backup, "work")),
  });
  await verifyOriginal(home, backup, commit);
  await put(backup, join(backup, "README.md"), instructions);
  progress?.("verified");
  // Older hosts refuse extra entries in this directory. Retain the lock inode
  // and this fence for the entire lifetime of the converted home.
  const payload = JSON.stringify(commit);
  await put(backup, join(home, fence), JSON.stringify({ payload, checksum: digest(payload) }));
  progress?.("committed");
  await finish(home, commit, progress);
};
export const resumeSqliteSwitch = async (
  input: { home: string; startedAt?: number; release?: string },
  progress?: Progress,
) => {
  const home = await realpath(input.home);
  if (!(await info(join(home, fence)))) return false;
  await directory(join(home, "pstdio.db.lock"));
  await regular(join(home, "pstdio.db.lock.sqlite"));
  const release = acquirePgliteLock(join(home, "pstdio.db"), true);
  try {
    const { payload, checksum } = JSON.parse(await read(join(home, fence)));
    if (typeof payload !== "string" || digest(payload) !== checksum) throw new Error("Damaged SQLite switch marker");
    const commit = parseCommit(JSON.parse(payload));
    if (
      commit.source !== home ||
      (input.startedAt !== undefined && commit.startedAt !== input.startedAt) ||
      (input.release !== undefined && commit.release !== input.release)
    )
      throw new Error("SQLite switch identity changed");
    if (await info(join(home, marker))) {
      await directory(join(home, marker));
      await regular(join(home, "app.db"));
      if ((await read(join(home, engineFile))) !== engine || (await info(join(home, "pstdio.db"))))
        throw new Error("Incomplete SQLite switch");
    } else {
      progress?.("resuming");
      await finish(home, commit, progress);
    }
    return true;
  } finally {
    release();
  }
};
