import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { priorityFromFile, testRunner } from "./test-discovery";

export const nativeSourceGroups = [
  "process-security",
  "filesystem-storage-1",
  "filesystem-storage-2",
  "filesystem-storage-3",
  "filesystem-storage-4",
] as const;
const filesystemStorageShards = nativeSourceGroups.filter((group) => group.startsWith("filesystem-storage-")).length;
export const windowsSourceContract = (file: string, root = resolve(import.meta.dir, "../..")) => {
  if (file.startsWith("packages/e2e/") || file.startsWith("scripts/")) return;
  // The Relay container supervisor uses POSIX process signals and executable scripts.
  if (file === "infra/relay/collector-process.p0.test.ts") return;
  if (!priorityFromFile(file) || priorityFromFile(file) === "P3" || !["bun", "api"].includes(testRunner(file))) return;
  if (/pglite-(lock|current-home)|rename-pglite-home|file-watch|watcher|symlink/.test(file))
    return { group: "filesystem-storage", reason: "Native filesystem watching, locking, rename and cleanup" };
  if (
    /windows|win32|process-command|process-tree|process-observer|native-capture|terminal-interrupt|performance-endpoint|shell-environment|credential/.test(
      file,
    )
  )
    return { group: "process-security", reason: "Windows process, shell, credential or permission boundary" };
  if (!existsSync(join(root, file))) return;
  const source = readFileSync(join(root, file), "utf8");
  if (/Windows|ConPTY|PowerShell|\bPTY\b|setRawMode|Bun\.spawn|spawnSync|execFileSync/.test(source))
    return {
      group: "process-security",
      reason: "Retain native process and terminal assertions, including helper-driven cases",
    };
  // Domain-object renames alone do not exercise the host filesystem.
  if (/node:fs|symlink|chmod|watchFile|fs\.watch/.test(source))
    return {
      group: "filesystem-storage",
      reason: "Retain mixed native filesystem assertions until their cases are audited",
    };
  if (/process\.platform\s*[!=]==?\s*["']win32|["']win32["']\s*[!=]==?\s*process\.platform/.test(source))
    return { group: "process-security", reason: "Retain existing Windows-specific assertions until split" };
};

export const selectWindowsSourceContracts = (files: string[], group: string) => {
  const shard = /^filesystem-storage-(\d+)$/.exec(group);
  const selected = files.filter(
    (file) => windowsSourceContract(file)?.group === (shard ? "filesystem-storage" : group),
  );
  // Mixed filesystem contracts run one file at a time; deal the sorted files across the Windows jobs.
  return shard
    ? selected.sort().filter((_, index) => index % filesystemStorageShards === Number(shard[1]) - 1)
    : selected;
};
