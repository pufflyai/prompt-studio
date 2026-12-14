import { readFile, readlink } from "node:fs/promises";

// Some sandbox kernels leave tty_nr and tpgid at zero even for an interactive PTY.
// Only use this evidence alongside the shell's live prompt marker (ADR 0033).
const idlePtyLeader = async (pid: number, fields: string[]) => {
  const [state, , group, session, tty, foreground] = fields;
  if (state !== "S" || group !== String(pid) || session !== String(pid) || tty !== "0" || foreground !== "0")
    return false;
  if (fields[17] !== "1") return false; // num_threads, field 20 in /proc/pid/stat
  const root = `/proc/${pid}`;
  if (!/^\/dev\/pts\/\d+$/.test(await readlink(`${root}/fd/0`))) return false;
  return (await readFile(`${root}/task/${pid}/children`, "utf8")).trim() === "";
};

// Temporary platform probe until Bun exposes the PTY foreground group. See ADR 0033.
// It runs every second for each open terminal, without starting probe subprocesses.
export const readTerminalForeground = async (pid: number, atPrompt = false) => {
  try {
    if (process.platform === "linux") {
      const stat = await readFile(`/proc/${pid}/stat`, "utf8");
      const fields = stat
        .slice(stat.lastIndexOf(")") + 1)
        .trim()
        .split(/\s+/);
      const group = Number(fields[5]);
      if (atPrompt && group === 0 && (await idlePtyLeader(pid, fields))) return { group: pid, name: "" };
      if (group <= 0 || !Number.isInteger(group)) return null;
      return { group, name: (await readFile(`/proc/${group}/comm`, "utf8")).trim() };
    }
    if (process.platform === "darwin") {
      const { readDarwinTerminalForeground } = await import("./terminal-foreground-darwin");
      return readDarwinTerminalForeground(pid);
    }
  } catch {
    return null;
  }
  return null;
};
