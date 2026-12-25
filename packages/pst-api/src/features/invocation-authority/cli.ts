import { dlopen, ptr } from "bun:ffi";
import { chmodSync, lstatSync, mkdirSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname } from "node:path";
import { readProcesses as readProcessIdentities } from "pst-extensions/process-identities";
import { invocationSocket } from "pst-paths";

type Binding = {
  signal: AbortSignal;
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

// Registrations can change while a provider is answering. Only consult new
// siblings on a retry. A departed request cannot grant or block a proof.
async function selectOwner(candidates: Set<Binding>, pids: number[], socket: Socket) {
  const checked = new Map<Binding, boolean>();
  while (!socket.destroyed && candidates.size) {
    const pending = [...candidates].filter((entry) => !checked.has(entry));
    if (!pending.length) {
      const owners = [...candidates].filter((entry) => checked.get(entry));
      return owners.length === 1 ? owners[0] : undefined;
    }
    await Promise.all(
      pending.map(async (entry) => {
        const cancelled = Promise.withResolvers<boolean>();
        const stop = () => cancelled.resolve(false);
        entry.signal.addEventListener("abort", stop, { once: true });
        socket.once("close", stop);
        try {
          const owns = await Promise.race([entry.owns([...pids]), cancelled.promise]);
          checked.set(entry, owns === true);
        } catch (error) {
          if (candidates.has(entry)) throw error;
        } finally {
          entry.signal.removeEventListener("abort", stop);
          socket.off("close", stop);
        }
      }),
    );
  }
}

async function identify(socket: Socket) {
  if (!bindings.size) return;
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
    const owner = await selectOwner(candidates, pids, socket);
    if (!owner || socket.destroyed) return;
    const after = await readProcessIdentities(performance.now() + 100, pids);
    if (
      path.some((p, i) => after[i]?.pid !== p.pid || after[i]?.started !== p.started || after[i]?.parent !== p.parent)
    )
      return;
    if (!socket.destroyed && candidates.has(owner)) return owner.issue();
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
  // Sequential requests reuse the host listener. It never keeps the host alive.
  const close = () => server.close();
  process.once("exit", close);
  return ready.catch((error) => {
    process.off("exit", close);
    close();
    listener = undefined;
    throw error;
  });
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
    const entry = { owns, issue, signal };
    entries.add(entry);
    bindings.set(pid, entries);
    const release = () => {
      if (!entries.delete(entry)) return;
      if (!entries.size) bindings.delete(pid);
    };
    signal.addEventListener("abort", release, { once: true });
    try {
      listener ??= listen();
      await listener;
      signal.throwIfAborted();
    } catch (error) {
      release();
      throw error;
    }
  };
};
