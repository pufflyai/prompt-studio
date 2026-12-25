import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolvePstStatePath } from "pst-paths";
import type { RelayWorkbench } from "./runtime";

const key = (...parts: (string | null)[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
type Project = Pick<RelayWorkbench, "relayOrigin" | "managerOrigin" | "accountId" | "workbenchId">;

// The directory's existence freezes all v1 writers. Only a verified, applied head earns a receipt.
export const createLegacyBridge = (project: Project, root = resolvePstStatePath()) => {
  const scope = key(project.relayOrigin, project.managerOrigin, project.accountId, project.workbenchId);
  const directory = join(root, "sync-upgrades", scope);
  const path = (owner: string | null, id: string) => join(directory, `${key(owner, id)}.json`);
  // Live checkpoints are replaceable. Their existence must never freeze a writer.
  const live = join(root, "sync-checkpoints", scope);
  const checkpointPath = (owner: string | null, id: string) => join(live, `${key(owner, id)}.json`);
  const digest = (state: Uint8Array) => createHash("sha256").update(state).digest("hex");
  const upgraded = () => existsSync(directory);
  const head = async (owner: string | null, id: string) => {
    const content = await readFile(path(owner, id), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (content === undefined) return undefined;
    const record = JSON.parse(content);
    if (
      record.documentId !== id ||
      record.spaceOwner !== owner ||
      !Number.isSafeInteger(record.head) ||
      record.head < 0
    )
      throw new Error("Invalid legacy sync receipt");
    return record.head as number;
  };
  let wake: (() => void) | undefined;
  let freezing: Promise<void> | undefined;
  const freeze = () =>
    (freezing ??= mkdir(directory, { recursive: true, mode: 0o700 })
      .then(() => {
        wake?.();
      })
      .catch((error) => {
        freezing = undefined;
        throw error;
      }));
  return {
    upgraded,
    head,
    checkpoint: (spaceOwner: string | null, documentId: string) => async (sequence: number, state: Uint8Array) => {
      if (upgraded()) return;
      if (!Number.isSafeInteger(sequence) || sequence < 0) throw new Error("Invalid legacy checkpoint");
      const target = checkpointPath(spaceOwner, documentId);
      const temp = `${target}.${crypto.randomUUID()}.tmp`;
      await mkdir(live, { recursive: true, mode: 0o700 });
      try {
        await writeFile(temp, JSON.stringify({ spaceOwner, documentId, head: sequence, digest: digest(state) }), {
          mode: 0o600,
          flag: "wx",
          flush: true,
        });
        await rename(temp, target);
      } finally {
        await rm(temp, { force: true });
      }
    },
    async documentHead(owner: string | null, id: string, load: () => Promise<Uint8Array | undefined>) {
      const frozen = await head(owner, id);
      if (frozen !== undefined) return frozen;
      const content = await readFile(checkpointPath(owner, id), "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (content === undefined) return;
      const row = JSON.parse(content);
      if (
        row.spaceOwner !== owner ||
        row.documentId !== id ||
        !Number.isSafeInteger(row.head) ||
        row.head < 0 ||
        typeof row.digest !== "string"
      )
        throw new Error("Invalid legacy checkpoint");
      const state = await load();
      if (state && digest(state) === row.digest) return row.head as number;
    },
    onUpgrade(listener: () => void) {
      wake = listener;
    },
    document(spaceOwner: string | null, documentId: string) {
      let saved: number | undefined;
      return {
        upgraded,
        freeze,
        async complete(sequence: number) {
          if (saved === sequence) return;
          if (!upgraded() || !Number.isSafeInteger(sequence) || sequence < 0)
            throw new Error("Invalid legacy completion");
          const target = path(spaceOwner, documentId);
          const temp = `${target}.${crypto.randomUUID()}.tmp`;
          try {
            await writeFile(temp, JSON.stringify({ spaceOwner, documentId, head: sequence }), { mode: 0o600 });
            // Install once without replacing a receipt from another reader or a previous run.
            await link(temp, target).catch(async (error: NodeJS.ErrnoException) => {
              if (error.code !== "EEXIST") throw error;
              if ((await head(spaceOwner, documentId)) !== sequence) throw new Error("Frozen head changed");
            });
            saved = sequence;
          } finally {
            await rm(temp, { force: true });
          }
        },
      };
    },
  };
};
const projects = new WeakMap<RelayWorkbench, ReturnType<typeof createLegacyBridge>>();
export const legacyBridge = (config: RelayWorkbench) => {
  let bridge = projects.get(config);
  if (!bridge) {
    bridge = createLegacyBridge(config);
    projects.set(config, bridge);
  }
  return bridge;
};
