import { setTimeout as delay } from "node:timers/promises";
import type { RuntimeActivitySummary } from "pst-api/runtime";
import { createLogger } from "pst-logging";
import { isRuntimePidAlive } from "./process-liveness";
import { type RuntimeDescriptor, readRuntimeDescriptor } from "./runtime-descriptor";

// A pending macOS permission prompt holds the read open. Startup must not wait for it.
const FOLDER_ACCESS_TIMEOUT_MS = 3_000;

type RuntimeFetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const runtimeRequest = (
  descriptor: RuntimeDescriptor,
  path: string,
  body: Record<string, unknown>,
  fetcher: RuntimeFetcher,
  signal?: AbortSignal,
) =>
  fetcher(`${descriptor.origin}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${descriptor.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ instanceId: descriptor.instanceId, ...body }),
    signal,
  });

export const promoteRuntime = async (descriptor: RuntimeDescriptor, fetcher: RuntimeFetcher = fetch) => {
  const response = await runtimeRequest(descriptor, "/runtime/promote", {}, fetcher);
  if (!response.ok) throw new Error(`Runtime ownership promotion failed with status ${response.status}`);
};

export const readRuntimeActivity = async (descriptor: RuntimeDescriptor, fetcher: RuntimeFetcher = fetch) => {
  const response = await fetcher(`${descriptor.origin}/runtime/activity`, {
    headers: { authorization: `Bearer ${descriptor.token}` },
  });
  if (!response.ok) throw new Error(`Runtime activity request failed with status ${response.status}`);
  return (await response.json()) as RuntimeActivitySummary;
};

/** Lists project folders the runtime may not read. A runtime that cannot answer counts as unblocked. */
export const readBlockedFolders = async (
  descriptor: RuntimeDescriptor,
  fetcher: RuntimeFetcher = fetch,
  signal?: AbortSignal,
) => {
  const timeout = AbortSignal.timeout(FOLDER_ACCESS_TIMEOUT_MS);
  try {
    const response = await fetcher(`${descriptor.origin}/runtime/folder-access`, {
      headers: { authorization: `Bearer ${descriptor.token}` },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const body = response.ok ? ((await response.json()) as { blocked?: unknown }) : null;
    return Array.isArray(body?.blocked) ? body.blocked.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
};

const parseRuntimeEvent = (block: string) => {
  const data = block
    .split("\n")
    .find((line) => line.startsWith("data: "))
    ?.slice(6);
  if (!data) return null;
  try {
    return JSON.parse(data) as { type?: unknown; instanceId?: unknown };
  } catch {
    return null;
  }
};

const readRuntimeShutdown = async (descriptor: RuntimeDescriptor, fetcher: RuntimeFetcher, signal?: AbortSignal) => {
  const response = await fetcher(`${descriptor.origin}/runtime/events`, {
    headers: { authorization: `Bearer ${descriptor.token}` },
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`Runtime event stream failed with status ${response.status}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const event = parseRuntimeEvent(block);
        if (event?.type === "intentional_shutdown" && event.instanceId === descriptor.instanceId) {
          return true;
        }
      }
      if (done) return false;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

export const observeRuntimeShutdown = async (
  descriptor: RuntimeDescriptor,
  onShutdown: () => void,
  fetcher: RuntimeFetcher = fetch,
  signal?: AbortSignal,
  onDisconnect?: () => void,
) => {
  let failures = 0;
  while (!signal?.aborted) {
    let observed = false;
    try {
      observed = await readRuntimeShutdown(descriptor, fetcher, signal);
    } catch {
      if (signal?.aborted) return;
    }
    if (observed) {
      onShutdown();
      return;
    }
    if (signal?.aborted) return;
    onDisconnect?.();
    if (signal?.aborted) return;
    failures += 1;
    if (failures === 2) {
      createLogger({ service: "pstdio", component: "runtime-events" }).error(
        { event: "runtime.events.disconnected", instanceId: descriptor.instanceId },
        "Runtime control stream disconnected repeatedly; reconnecting",
      );
    }
    await delay(Math.min(failures * 250, 5000), undefined, { signal }).catch(() => {});
  }
};

export type RuntimeShutdownResult =
  | { state: "accepted" }
  | { state: "active"; activity: RuntimeActivitySummary; confirmation?: string }
  | { state: "failed" };

export const requestRuntimeShutdown = async (
  descriptor: RuntimeDescriptor,
  force: boolean,
  fetcher: RuntimeFetcher = fetch,
  signal?: AbortSignal,
  confirmation?: string,
): Promise<RuntimeShutdownResult> => {
  try {
    const response = await runtimeRequest(descriptor, "/runtime/shutdown", { force, confirmation }, fetcher, signal);
    if (response.status === 202) return { state: "accepted" };
    if (response.status === 409) {
      const body = (await response.json()) as {
        activity?: RuntimeActivitySummary;
        confirmation?: unknown;
        error?: string;
      };
      if (body.error === "runtime_active" && body.activity)
        return {
          state: "active",
          activity: body.activity,
          ...(typeof body.confirmation === "string" ? { confirmation: body.confirmation } : {}),
        };
    }
    return { state: "failed" };
  } catch {
    return { state: "failed" };
  }
};

type WaitForRuntimeExitDeps = {
  isPidAlive: (pid: number) => boolean;
  readDescriptor: (path: string) => RuntimeDescriptor | null;
  sleep: (milliseconds: number) => Promise<void>;
};

export const waitForRuntimeExit = async (
  descriptorPath: string,
  descriptor: RuntimeDescriptor,
  overrides: Partial<WaitForRuntimeExitDeps> = {},
) => {
  const isPidAlive = overrides.isPidAlive ?? isRuntimePidAlive;
  const readDescriptor = overrides.readDescriptor ?? readRuntimeDescriptor;
  const sleep = overrides.sleep ?? Bun.sleep;

  while (true) {
    const current = readDescriptor(descriptorPath);
    const matchingDescriptor = current?.pid === descriptor.pid && current.instanceId === descriptor.instanceId;
    if (!isPidAlive(descriptor.pid) && !matchingDescriptor) return;
    await sleep(50);
  }
};
