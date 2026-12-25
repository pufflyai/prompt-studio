import { dlopen, ptr } from "bun:ffi";
import { chmodSync, lstatSync, mkdirSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname } from "node:path";
import { readProcesses as readProcessIdentities } from "pst-extensions/process-identities";
import { invocationSocket } from "pst-paths";

type Binding = {
  owns: (pids: number[]) => Promise<boolean>;
  issue: () => string | undefined;
};

const bindings = new Map<number, Set<Binding>>();
const linux = process.platform === "linux";
const load = () =>
  dlopen(linux ? "libc.so.6" : "/usr/lib/libSystem.B.dylib", {
    getsockopt: { args: ["int", "int", "int", "ptr", "ptr"], returns: "int" },
  });
let library: ReturnType<typeof load> | undefined;

// The kernel supplies the peer PID. No data from the caller participates in selection.
function peer(socket: Socket) {
  const fd = (socket as Socket & { _handle?: { fd?: number } })._handle?.fd;
  if (fd === undefined || fd < 0) return;
  const data = new Int32Array(linux ? 3 : 1);
  const size = new Uint32Array([data.byteLength]);
  library ??= load();
  // Linux SOL_SOCKET/SO_PEERCRED (ucred) and Darwin SOL_LOCAL/LOCAL_PEERPID.
  if (
    library.symbols.getsockopt(fd, linux ? 1 : 0, linux ? 17 : 2, ptr(data), ptr(size)) !== 0 ||
    size[0] !== data.byteLength
  )
    return;
  if (linux && data[1] !== process.getuid!()) return;
  return data[0];
}

async function identify(socket: Socket) {
  const pid = peer(socket);
  if (!pid || pid < 2) return;
  const deadline = performance.now() + 100;
  const path = [];
  let current = pid;
  // Only inspect the caller's ancestry, never enumerate the machine's processes.
  while (current > 1 && path.length < 16) {
    const [row] = await readProcessIdentities(deadline, [current]);
    if (!row || row.state.includes("Z") || row.state.includes("E")) return;
    path.push(row);
    const candidates = bindings.get(row.parent);
    if (!candidates) {
      current = row.parent;
      continue;
    }
    const pids = path.map((p) => p.pid);
    const matches = await Promise.all(
      [...candidates].map(async (b) => ((await b.owns([...pids])) === true ? b : null)),
    );
    const owners = matches.filter((b) => b !== null);
    const owner = owners[0];
    if (owners.length !== 1 || !owner || socket.destroyed) return;
    const after = await readProcessIdentities(performance.now() + 100, pids);
    if (
      path.some((p, i) => after[i]?.pid !== p.pid || after[i]?.started !== p.started || after[i]?.parent !== p.parent)
    )
      return;
    if (!socket.destroyed && candidates.has(owner) && candidates.size === matches.length) return owner.issue();
    return;
  }
}

function listen() {
  const path = invocationSocket(process.pid);
  const dir = dirname(path);
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const owner = lstatSync(dir);
  if (!owner.isDirectory() || owner.uid !== process.getuid!() || (owner.mode & 0o077) !== 0)
    throw new Error("Unsafe local CLI socket directory.");
  // A killed host can leave a socket behind until its PID is reused.
  if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) unlinkSync(path);
  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    socket.setTimeout(2000, () => socket.destroy());
    void identify(socket).then(
      (proof) => socket.end(proof ?? ""),
      () => socket.destroy(),
    );
  });
  server.maxConnections = 64;
  const ready = new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      try {
        chmodSync(path, 0o600);
        server.unref();
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });
  return { server, ready };
}

let listener: ReturnType<typeof listen> | undefined;

// One listener per host, shared by live providers. Drop the binding on lease revocation.
export const cliBinding = (issue: Binding["issue"], signal: AbortSignal) => {
  if (process.platform !== "linux" && process.platform !== "darwin") return;
  let bound = false;
  return async (pid: number, owns: Binding["owns"]) => {
    signal.throwIfAborted();
    if (bound || !Number.isSafeInteger(pid) || pid <= 1 || typeof owns !== "function")
      throw new Error("Invalid CLI provider.");
    bound = true;
    const entries = bindings.get(pid) ?? new Set<Binding>();
    const entry = { owns, issue };
    entries.add(entry);
    bindings.set(pid, entries);
    const release = () => {
      if (!entries.delete(entry)) return;
      if (!entries.size) bindings.delete(pid);
      if (!bindings.size) {
        listener?.server.close();
        listener = undefined;
      }
    };
    signal.addEventListener("abort", release, { once: true });
    try {
      listener ??= listen();
      await listener.ready;
      signal.throwIfAborted();
    } catch (error) {
      release();
      throw error;
    }
  };
};
