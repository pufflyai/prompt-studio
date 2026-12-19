import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolvePstdioStatePath } from "pstdio-paths";
import type { RelayWorkbench } from "./runtime";

const key = (...parts: (string | null)[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
type Project = Pick<RelayWorkbench, "relayOrigin" | "managerOrigin" | "accountId" | "workbenchId">;

// The directory's existence freezes all v1 writers. Only a verified, applied head earns a receipt.
export const createLegacyBridge = (project: Project, root = resolvePstdioStatePath()) => {
  const scope = key(project.relayOrigin, project.managerOrigin, project.accountId, project.workbenchId);
  const directory = join(root, "sync-upgrades", scope);
  const path = (owner: string | null, id: string) => join(directory, `${key(owner, id)}.json`);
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
