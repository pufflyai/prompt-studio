import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { segment } from "./space-file";

const periods = [1, 12, 24] as const;
type Hours = (typeof periods)[number];
const pointName = /^point-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const schema = z
  .array(
    z
      .object({
        hours: z.union([z.literal(1), z.literal(12), z.literal(24)]),
        directory: z.string().regex(pointName),
        capturedAt: z.iso.datetime(),
        personal: z
          .string()
          .regex(/^private-[0-9a-f]{64}\.db$/)
          .optional(),
      })
      .strict(),
  )
  .max(3);
export type RecoverySlot = z.infer<typeof schema>[number];

const syncDirectory = (dir: string) => {
  if (process.platform === "win32") return;
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};
export const recoveryRoot = (home: string, projectId: string, create = false) => {
  let root = home;
  for (const name of ["records", segment(projectId), "recovery"]) {
    const path = join(root, name);
    if (!lstatSync(path, { throwIfNoEntry: false })) {
      if (!create) return;
      mkdirSync(path, { mode: 0o700 });
      syncDirectory(root);
    }
    if (!lstatSync(path).isDirectory()) throw new Error("Invalid recovery directory");
    root = path;
  }
  return root;
};
export const readSlots = (root: string) => {
  const path = join(root, "points.json");
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return [];
  if (!file.isFile()) throw new Error("Invalid recovery index");
  const entries = schema.parse(JSON.parse(readFileSync(path, "utf8")));
  if (new Set(entries.map((row) => row.hours)).size !== entries.length) throw new Error("Duplicate recovery slot");
  for (const entry of entries) {
    const point = join(root, entry.directory);
    if (
      !lstatSync(point).isDirectory() ||
      !lstatSync(join(point, "project.db")).isFile() ||
      (entry.personal && !lstatSync(join(point, entry.personal)).isFile())
    )
      throw new Error("Invalid recovery point");
  }
  return entries;
};
const prune = (root: string, slots: RecoverySlot[]) => {
  const keep = new Set(slots.map((slot) => slot.directory));
  for (const name of readdirSync(root)) {
    if (pointName.test(name) && !keep.has(name)) rmSync(join(root, name), { recursive: true, force: true });
  }
};
// All periods due at once refer to one generation. A single rename publishes
// both spaces before any superseded files become eligible for deletion.
const publish = (root: string, slots: RecoverySlot[], cleanup = true) => {
  const tmp = join(root, "points.tmp");
  rmSync(tmp, { force: true });
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(slots));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, join(root, "points.json"));
  syncDirectory(root);
  if (cleanup) prune(root, slots);
};
const full = (error: unknown) =>
  error instanceof Error && "code" in error && ["ENOSPC", "SQLITE_FULL"].includes(String(error.code));
export const rotateRecovery = async (
  root: string,
  now: Date,
  write: (dir: string, capturedAt: string) => Promise<string | undefined>,
) => {
  const existing = readSlots(root);
  prune(root, existing);
  const due = periods.filter((hours) => {
    const slot = existing.find((row) => row.hours === hours);
    return !slot || now.getTime() - Date.parse(slot.capturedAt) >= hours * 3600000;
  });
  const capture = async (hours: readonly Hours[]) => {
    const directory = `point-${crypto.randomUUID()}`;
    const dir = join(root, directory);
    mkdirSync(dir, { mode: 0o700 });
    const capturedAt = now.toISOString();
    let personal: string | undefined;
    try {
      personal = await write(dir, capturedAt);
      syncDirectory(root);
    } catch (error) {
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
    const retained = readSlots(root).filter((slot) => !hours.includes(slot.hours));
    publish(
      root,
      [...retained, ...hours.map((hours) => ({ hours, directory, capturedAt, personal }))].sort(
        (a, b) => a.hours - b.hours,
      ),
    );
  };
  if (!due.length) return;
  try {
    await capture(due);
  } catch (error) {
    if (!full(error)) throw error;
    // Never discard the previous 12-hour copy to make its replacement fit.
    const current = readSlots(root);
    publish(
      root,
      current.filter((slot) => slot.hours === 12),
    );
    if (due.includes(12) && !current.some((s) => s.hours === 12 && s.capturedAt === now.toISOString()))
      await capture([12]);
  }
};

// Keep the selected generation while writing the undo point. A failed
// preflight or rejected save leaves the user's selected point available.
export const replaceForRestore = async (input: {
  root: string;
  selected: RecoverySlot;
  write: (directory: string, capturedAt: string) => Promise<string | undefined>;
  commit: () => Promise<void>;
}) => {
  const { root, selected, write, commit } = input;
  const previous = readSlots(root);
  const directory = `point-${crypto.randomUUID()}`;
  const dir = join(root, directory);
  const capturedAt = new Date(Math.max(Date.now(), Date.parse(selected.capturedAt) + 1)).toISOString();
  mkdirSync(dir, { mode: 0o700 });
  const personal = await write(dir, capturedAt);
  const next = previous.map((slot) =>
    slot.hours === selected.hours ? { hours: slot.hours, capturedAt, directory, personal } : slot,
  );
  syncDirectory(root);
  publish(root, next, false);
  try {
    await commit();
  } catch (error) {
    publish(root, previous);
    throw error;
  }
  prune(root, next);
};
