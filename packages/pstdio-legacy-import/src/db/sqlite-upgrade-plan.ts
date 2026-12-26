import { createHash, randomUUID } from "node:crypto";
import { lstat, open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { documentFilesFor } from "../services/extension-storage/document-files";
import { recoveryFilesFor } from "../services/extension-storage/recovery-files";
import { requireArchivedMirrorOwners } from "./artifact-projection-admission";
import { openUpgradeClone } from "./open-database";
import { flushDirectory } from "./pglite-home-recovery";
import { withSqliteUpgradeClone } from "./sqlite-upgrade-clone";
import { changedUpgradeUnits, readSqliteUpgradeInventory } from "./sqlite-upgrade-inventory";

type Inventory = Awaited<ReturnType<typeof readSqliteUpgradeInventory>>;
const checksum = (inventory: Inventory) => createHash("sha256").update(JSON.stringify(inventory)).digest("hex");
const baseline = async (path: string, source: string, inventory: Inventory): Promise<Inventory> => {
  const exists = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (exists) {
    if (!exists.isFile()) throw new Error("Invalid SQLite upgrade plan");
    const saved = JSON.parse(await readFile(path, "utf8"));
    if (
      saved?.format !== 1 ||
      saved.source !== source ||
      !saved.inventory ||
      saved.checksum !== checksum(saved.inventory)
    )
      throw new Error("SQLite upgrade plan is damaged or belongs to a different source");
    return saved.inventory;
  }
  const temporary = `${path}.${randomUUID()}`;
  const file = await open(temporary, "wx", 0o600);
  try {
    try {
      await file.writeFile(JSON.stringify({ format: 1, source, inventory, checksum: checksum(inventory) }));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
    await flushDirectory(dirname(path));
  } finally {
    await rm(temporary, { force: true });
  }
  return inventory;
};

// This step only inventories the private database. Staging and verifying external assets,
// semantic conversion and publishing the engine marker are separate steps. Never replace
// the original baseline before every changed unit has had its cursor reset.
type Upgrade = Parameters<typeof withSqliteUpgradeClone>[0];
type Plan = { startedAt: number; inventory: Inventory; changed: ReturnType<typeof changedUpgradeUnits> };
export const withPlannedClone = <T>(
  input: Upgrade,
  use: (
    plan: Plan,
    db: Awaited<ReturnType<typeof openUpgradeClone>>["pglite"],
    backup: string,
    files: ReturnType<typeof documentFilesFor>,
    recovery: ReturnType<typeof recoveryFilesFor>,
  ) => Promise<T>,
  afterClose?: (startedAt: number) => Promise<void>,
) =>
  withSqliteUpgradeClone(input, async ({ path, backup, startedAt, original: originalPath }) => {
    const folder = join(input.home, "upgrade");
    const source = `${startedAt}:${await readFile(join(backup, "done"), "utf8")}`;
    const clone = await openUpgradeClone(path);
    let result: T;
    try {
      await requireArchivedMirrorOwners(clone.db, originalPath);
      const inventory = await readSqliteUpgradeInventory(clone.pglite);
      const original = await baseline(join(folder, "plan.json"), source, inventory);
      result = await use(
        { startedAt, inventory, changed: changedUpgradeUnits(original, inventory) },
        clone.pglite,
        backup,
        documentFilesFor(clone.db),
        recoveryFilesFor(clone.db),
      );
    } finally {
      await clone.close();
    }
    await afterClose?.(startedAt);
    return result;
  });

export const planSqliteUpgrade = (input: Upgrade) => withPlannedClone(input, async (plan) => plan);
