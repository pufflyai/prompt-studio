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

  const stop = async (confirmation?: string) => {
    const result = await waitForStartup(signal, () =>
      deps.requestRuntimeShutdown(descriptor, false, undefined, signal, confirmation),
    );
    // The runtime persists shutdown intent before its HTTP response can be lost.
    const receipt = result.state === "failed" ? readRuntimeShutdown(descriptorPath) : null;
    const stopping = receipt?.pid === descriptor.pid && receipt.instanceId === descriptor.instanceId;
    return stopping ? { state: "accepted" as const } : result;
  };
  let shutdown = await stop();
  while (shutdown.state === "active") {
    const { activity, confirmation } = shutdown;
    // Never send an unconditional force request, even to an older runtime.
    if (!confirmation) return false;
    const confirmed = await waitForStartup(signal, () => input.confirm({ folders, activity }));
    if (!confirmed) return false;
    shutdown = await stop(confirmation);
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
