import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { workQueue } from "../cloud-records";
import type { Api } from "./connection";

// A test environment is one PocketCoder workspace of the configured template.
export interface Environment {
  id: string;
  external_id: string;
  state: string;
  reason_code: string | null;
  change_cursor: number;
  created_at: string;
  deadline_at: string | null;
  template: { name: string; version: string };
  metadata: Record<string, string>;
  failure: { log_tail: string } | null;
}

const PURPOSE = "remote-testing";
const MANAGED_PURPOSES = [PURPOSE, "pstdio-preview"];
export const workspaceProjectKey = "pstdio_cloud_workspaces_project_id";

// The previous installation owns separate run claims. Its workers stay outside this inventory.
export function isManagedEnvironment(environment: Environment, projectId: string) {
  const metadata = environment.metadata;
  return metadata?.[workspaceProjectKey] === projectId && MANAGED_PURPOSES.includes(metadata.purpose);
}
const ACTIVE = ["queued", "provisioning", "connected", "ready"];
const ENDED = ["succeeded", "failed", "canceled", "expired", "preserved"];
export const stoppingOrEnded = (state: string) =>
  state === "terminating" || state === "preserving" || ENDED.includes(state);
const path = (id: string) => `/v1/workspaces/${encodeURIComponent(id)}`;

export async function listEnvironments(api: Api, projectId: string, includeEnded = false) {
  const environments: Environment[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page: { items: Environment[]; next_cursor: string | null } = await api({
      method: "GET",
      path: `/v1/workspaces?${query}`,
    });
    environments.push(
      ...page.items.filter(
        (item) => (includeEnded || ACTIVE.includes(item.state)) && isManagedEnvironment(item, projectId),
      ),
    );
    cursor = page.next_cursor;
  } while (cursor);
  return environments;
}

export async function readEnvironment(api: Api, id: string, signal?: AbortSignal) {
  return api<Environment>({ method: "GET", path: path(id), signal });
}

export async function readManagedEnvironment(api: Api, id: string, projectId: string, signal?: AbortSignal) {
  const environment = await readEnvironment(api, id, signal);
  if (!isManagedEnvironment(environment, projectId))
    throw new Error("Select an environment managed by Cloud Workspaces for this project.");
  return environment;
}

export async function waitUntilReady(api: Api, environment: Environment, signal?: AbortSignal) {
  let current = environment;
  while (current.state !== "ready") {
    // A stopping environment reports its failure only once it has ended.
    if (ENDED.includes(current.state))
      throw new Error(
        `Environment ${current.id} is ${current.state}${current.reason_code ? ` (${current.reason_code})` : ""}. ${current.failure?.log_tail ?? ""}`.trim(),
      );
    signal?.throwIfAborted();
    const change = await api<{ workspace: Environment }>({
      method: "GET",
      path: `${path(current.id)}/changes?after=${current.change_cursor}&wait=30`,
      timeoutMs: 40_000,
      signal,
    });
    current = change.workspace;
  }
  return current;
}

export async function stopEnvironment(api: Api, id: string, signal?: AbortSignal) {
  return api<Environment>({ method: "POST", path: `${path(id)}/cancel`, signal });
}

export type Claim = {
  runId: string;
  until?: number;
  setup?: { until: number; stop: boolean; environmentId: string };
  legacy?: { environmentId: string };
};

// Older readers use until to decide reuse. Keep them from expiring new ownership.
export const durableClaim = (runId: string) => ({ runId, until: Number.MAX_SAFE_INTEGER });

// Ownership ends through collection or cleanup, never through elapsed wall time.
export async function claimEnvironment(
  store: ExtensionStorageApi,
  id: string,
  runId: string,
  setup?: Omit<NonNullable<Claim["setup"]>, "environmentId">,
) {
  const claims = workQueue<Claim>(store, "environment-claims");
  const current = await claims.lookup(id);
  if (current) return current.runId === runId;
  return claims.reserve(id, {
    ...durableClaim(runId),
    ...(setup ? { setup: { ...setup, environmentId: id } } : {}),
  });
}

export async function releaseEnvironment(store: ExtensionStorageApi, id: string, runId: string) {
  const claims = workQueue<Claim>(store, "environment-claims");
  while (true) {
    const current = await claims.open(id);
    if (current?.value.runId !== runId) return;
    if (await claims.release(current)) return;
  }
}

export async function ownsEnvironment(store: ExtensionStorageApi, id: string, runId: string) {
  return (await activeRun(store, id)) === runId;
}

export async function activeRun(store: ExtensionStorageApi, id: string) {
  const claim = await workQueue<Claim>(store, "environment-claims").lookup(id);
  return claim?.runId ?? null;
}

export async function isBusy(store: ExtensionStorageApi, id: string) {
  return Boolean(await activeRun(store, id));
}
