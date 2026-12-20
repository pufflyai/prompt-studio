import { dlopen, ptr } from "bun:ffi";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";

export type ProcessEntry = {
  pid: number;
  parent: number;
  group: number;
  state: string;
  started: string;
  threads?: number;
};

export const timeLeft = (deadline: number) => Math.ceil(deadline - performance.now());
export const unfinished = () => new Error("The extension backend worker process tree did not stop.");

const checkLinuxNamespace = () => {
  if (Number(readlinkSync("/proc/self")) !== process.pid)
    throw new Error("The extension backend process table is outside the host PID namespace.");
};

const readProc = <Value>(read: () => Value) => {
  try {
    return read();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ESRCH" || code === "EPERM" || code === "EACCES") return;
    throw error;
  }
};

const linuxProcesses = (deadline: number, pids?: number[]) => {
  checkLinuxNamespace();
  return (pids ?? readdirSync("/proc").filter((entry) => /^\d+$/.test(entry))).flatMap((pid) => {
    if (timeLeft(deadline) <= 0) throw unfinished();
    const stat = readProc(() => readFileSync(`/proc/${pid}/stat`, "utf8"));
    if (!stat) return [];
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ", 20);
    const [state, parent, group] = fields;
    // procfs start time is counted in ticks and distinguishes reused PIDs.
    const started = fields[19];
    if (!state || !started) return [];
    return [
      { pid: Number(pid), parent: Number(parent), group: Number(group), state, started, threads: Number(fields[17]) },
    ];
  });
};

export const readProcesses = async (deadline: number, pids?: number[]): Promise<ProcessEntry[]> => {
  if (pids?.length === 0) return [];
  if (process.platform === "linux") return linuxProcesses(deadline, pids);
  if (timeLeft(deadline) <= 0) throw unfinished();
  return darwinProcesses(deadline, pids);
};

const readLinuxChildren = (pid: number, deadline: number) => {
  checkLinuxNamespace();
  const tasks = readProc(() => readdirSync(`/proc/${pid}/task`)) ?? [];
  // A child is listed under the task that forked it, which need not be the process leader.
  return tasks.flatMap((tid) => {
    if (timeLeft(deadline) <= 0) throw unfinished();
    const children = readProc(() => readFileSync(`/proc/${pid}/task/${tid}/children`, "utf8")) ?? "";
    return children.trim().split(/\s+/).filter(Boolean).map(Number);
  });
};

const loadDarwinProcessList = () =>
  dlopen("/usr/lib/libproc.dylib", {
    proc_listchildpids: { args: ["i32", "ptr", "i32"], returns: "i32" },
    proc_listallpids: { args: ["ptr", "i32"], returns: "i32" },
    proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
  });
let darwinProcessList: ReturnType<typeof loadDarwinProcessList> | undefined;
const darwinLibrary = () => {
  darwinProcessList ??= loadDarwinProcessList();
  return darwinProcessList.symbols;
};

// struct proc_bsdinfo from <sys/proc_info.h>, read with PROC_PIDTBSDINFO.
const PROC_PIDTBSDINFO = 3;
const BSD_INFO_SIZE = 136;
const PROC_FLAG_INEXIT = 4;
// Darwin process states from <sys/proc.h>, as the first letter `ps` prints for them.
const darwinStates: Record<number, string> = { 1: "R", 2: "R", 3: "S", 4: "T", 5: "Z" };

/**
 * Reads process identity through libproc instead of spawning `ps`, which cost the backend a
 * process launch per sample. Processes that cannot be inspected, such as zombies or another
 * user's processes, are left out, which callers already treat as not running.
 */
const readDarwinProcess = (pid: number, info: Uint8Array): ProcessEntry | undefined => {
  if (darwinLibrary().proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, ptr(info), BSD_INFO_SIZE) !== BSD_INFO_SIZE) return;
  const view = new DataView(info.buffer, info.byteOffset, BSD_INFO_SIZE);
  const flags = view.getUint32(0, true);
  const state = darwinStates[view.getUint32(4, true)];
  if (!state) return;
  return {
    pid: view.getUint32(12, true),
    parent: view.getUint32(16, true),
    group: view.getUint32(100, true),
    state: flags & PROC_FLAG_INEXIT ? `${state}E` : state,
    // Start time to the microsecond distinguishes reused PIDs.
    started: `${view.getBigUint64(120, true)}.${view.getBigUint64(128, true)}`,
  };
};

const listDarwinProcesses = (deadline: number) => {
  const { proc_listallpids } = darwinLibrary();
  for (let capacity = 1024; timeLeft(deadline) > 0; capacity *= 2) {
    const pids = new Int32Array(capacity);
    const count = proc_listallpids(ptr(pids), pids.byteLength);
    if (count <= 0) return [];
    if (count < capacity) return Array.from(pids.subarray(0, count));
  }
  throw unfinished();
};

const darwinProcesses = (deadline: number, pids?: number[]) => {
  const info = new Uint8Array(BSD_INFO_SIZE);
  return (pids ?? listDarwinProcesses(deadline)).flatMap((pid) => {
    if (timeLeft(deadline) <= 0) throw unfinished();
    const row = readDarwinProcess(pid, info);
    return row ? [row] : [];
  });
};

const readDarwinChildren = (pid: number, deadline: number) => {
  const { proc_listchildpids } = darwinLibrary();
  // libproc returns the PID count. A full buffer may omit children.
  for (let capacity = 16; timeLeft(deadline) > 0; capacity *= 2) {
    const children = new Int32Array(capacity);
    const count = proc_listchildpids(pid, children, children.byteLength);
    if (count <= 0) return [];
    if (count < capacity) return Array.from(children.subarray(0, count));
  }
  throw unfinished();
};

export const readDirectChildren = (pid: number, deadline: number) =>
  process.platform === "linux" ? readLinuxChildren(pid, deadline) : readDarwinChildren(pid, deadline);
