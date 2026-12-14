import { createAppServerRpc, type RpcMessage } from "./app-server-rpc";
import type { SpawnDeps } from "./codex-process";

interface Owner {
  receive: (message: RpcMessage) => void;
  disconnect: () => void;
}
interface OwnedThread {
  identity: string;
  owner?: Owner;
  closing?: { confirm: () => void; done: Promise<void> };
}
const messageThread = (message: RpcMessage) =>
  message.params?.threadId ?? (message.params?.thread as { id?: string } | undefined)?.id;
export const serverEnvironment = (env?: Record<string, string>) => {
  const base = Object.fromEntries(
    Object.entries({ ...process.env, ...env }).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  delete base.PSTDIO_INVOCATION_TOKEN;
  delete base.PSTDIO_SESSION_ID;
  delete base.PSTDIO_PROJECT_ID;
  return base;
};
export const createAppServerTransport = (env: Record<string, string>, deps: SpawnDeps) => {
  const child = deps.spawnProcess(
    [
      "app-server",
      "--listen",
      "stdio://",
      "--enable",
      "default_mode_request_user_input",
      "-c",
      "thread_unload_delay_secs=0",
    ],
    { env },
  );
  let closed = false;
  const owners = new Set<Owner>();
  const threads = new Map<string, OwnedThread>();
  const rpc = createAppServerRpc(child, (message) => {
    const id = messageThread(message);
    if (typeof id !== "string") return;
    const thread = threads.get(id);
    if (message.method === "thread/closed") thread?.closing?.confirm();
    thread?.owner?.receive(message);
  });
  const disconnect = () => {
    if (closed) return;
    closed = true;
    for (const thread of threads.values()) thread.closing?.confirm();
    for (const owner of owners) owner.disconnect();
    child.kill();
  };
  rpc.finished.then(disconnect, disconnect);
  const ready = rpc
    .request("initialize", {
      clientInfo: { name: "pstdio", version: "1" },
      capabilities: { experimentalApi: true },
    })
    .then(() => rpc.write({ method: "initialized" }));
  ready.catch(disconnect);
  const detachThread = async (id: string, confirmation: Promise<void>, keepTransport: boolean) => {
    // Unsubscribe acknowledges detachment before Codex finishes unloading the thread.
    const result = (await rpc.request("thread/unsubscribe", { threadId: id })) as { status?: string } | undefined;
    if (result?.status !== "unsubscribed") {
      if (result?.status === "notLoaded") return;
      if (keepTransport || owners.size !== 1) throw new Error("Codex did not confirm thread unload.");
      disconnect();
      return;
    }
    // With no other owners we can retire the entire server and wait for its exit.
    if (!keepTransport && owners.size === 1) disconnect();
    await confirmation;
  };
  const releaseThread = (id: string, thread: OwnedThread, keepTransport = false) => {
    if (thread.closing) return thread.closing.done;
    const confirmation = Promise.withResolvers<void>();
    const done = Promise.resolve().then(async () => {
      try {
        if (!closed) await detachThread(id, confirmation.promise, keepTransport);
      } catch (error) {
        if (!closed) throw error;
      } finally {
        thread.closing = undefined;
      }
      thread.owner = undefined;
    });
    thread.closing = { confirm: confirmation.resolve, done };
    return done;
  };
  return {
    ...rpc,
    ready,
    pid: child.pid,
    isClosed: () => closed,
    retain: (owner: Owner) => {
      owners.add(owner);
    },
    claim: (id: string, identity: string, owner: Owner) => {
      const previous = threads.get(id);
      if (previous && previous.identity !== identity)
        throw new Error("Native Codex thread belongs to a different host session.");
      if (previous?.owner && previous.owner !== owner) throw new Error("Native Codex thread already has an owner.");
      threads.set(id, { identity, owner });
    },
    // A fork has no host owner until the caller receives its ID. Reserve it through native closure.
    releaseCopy: async (id: string) => {
      if (threads.has(id)) throw new Error("Native Codex copy already belongs to a session.");
      const copy = { identity: "" };
      threads.set(id, copy);
      await releaseThread(id, copy, true);
      threads.delete(id);
    },
    /** Keep the owner and shared connection while proving its native thread has unloaded. */
    unload: async (owner: Owner) => {
      for (const [id, entry] of threads) {
        if (entry.owner === owner) await releaseThread(id, entry, true);
      }
    },
    release: async (owner: Owner) => {
      for (const [id, entry] of threads) {
        if (entry.owner === owner) await releaseThread(id, entry);
      }
      owners.delete(owner);
      if (!owners.size) {
        disconnect();
        await Promise.all([child.onExit, rpc.finished.catch(() => {})]);
      }
    },
    dispose: async () => {
      disconnect();
      await Promise.all([child.onExit, rpc.finished.catch(() => {})]);
    },
  };
};
