import { readdir } from "node:fs/promises";
import {
  type RuntimeDescriptor,
  type RuntimeShutdownResult,
  type readBlockedFolders,
  readRuntimeShutdown,
  type requestRuntimeShutdown,
  type waitForRuntimeExit,
} from "pstdio/runtime";

export type BlockedRuntime = {
  folders: string[];
  activity: Extract<RuntimeShutdownResult, { state: "active" }>["activity"];
};

type ReplaceBlockedRuntimeDeps = {
  readBlockedFolders: typeof readBlockedFolders;
  canReadFolder: (path: string) => Promise<boolean>;
  requestRuntimeShutdown: typeof requestRuntimeShutdown;
  waitForRuntimeExit: typeof waitForRuntimeExit;
  sleep: (milliseconds: number) => Promise<void>;
};

export const canReadFolder = (path: string) =>
  readdir(path).then(
    () => true,
    () => false,
  );

// A macOS permission prompt can keep readdir pending even after Quit. Stop waiting
// without letting a late answer resume the restart sequence.
const waitForStartup = async <T>(signal: AbortSignal, start: () => Promise<T>) => {
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers<never>();
  const onAbort = () => cancelled.reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const result = await Promise.race([start(), cancelled.promise]);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
};

/**
 * macOS gives a runtime the folder permissions of the program that started it. Stops a running
 * runtime that cannot open project folders this app can, and reports whether it stopped. Active
 * work ends only with the person's consent.
 */
export const stopBlockedRuntime = async (
  input: {
    descriptor: RuntimeDescriptor;
    descriptorPath: string;
    signal: AbortSignal;
    confirm: (blocked: BlockedRuntime) => Promise<boolean>;
  },
  deps: ReplaceBlockedRuntimeDeps,
) => {
  const { descriptor, descriptorPath, signal } = input;
  const blocked = await waitForStartup(signal, () => deps.readBlockedFolders(descriptor, undefined, signal));
  const folders: string[] = [];
  for (const folder of blocked) {
    if (await waitForStartup(signal, () => deps.canReadFolder(folder))) folders.push(folder);
  }
  // A folder this app cannot open either would stay unreadable after a restart.
  if (!folders.length) return false;

  const stop = async (force: boolean) => {
    const result = await waitForStartup(signal, () =>
      deps.requestRuntimeShutdown(descriptor, force, undefined, signal),
    );
    // The runtime persists shutdown intent before its HTTP response can be lost.
    const receipt = result.state === "failed" ? readRuntimeShutdown(descriptorPath) : null;
    const stopping = receipt?.pid === descriptor.pid && receipt.instanceId === descriptor.instanceId;
    return stopping ? { state: "accepted" as const } : result;
  };
  const agreed = new Set<string>();
  let shutdown = await stop(false);
  while (shutdown.state === "active") {
    const { activity } = shutdown;
    const work = [...activity.sessions, ...activity.terminals, ...activity.jobs].map(({ id }) => id);
    // Work that started while the question was open has not been agreed to.
    if (agreed.size && work.every((id) => agreed.has(id))) {
      shutdown = await stop(true);
      break;
    }
    const confirmed = await waitForStartup(signal, () => input.confirm({ folders, activity }));
    if (!confirmed) return false;
    for (const id of work) agreed.add(id);
    shutdown = await stop(false);
  }
  if (shutdown.state !== "accepted") return false;
  await waitForStartup(signal, () =>
    deps.waitForRuntimeExit(descriptorPath, descriptor, {
      sleep: async (milliseconds) => {
        signal.throwIfAborted();
        await deps.sleep(milliseconds);
      },
    }),
  );
  return true;
};
