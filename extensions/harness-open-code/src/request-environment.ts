import type { HarnessSession } from "@pstdio/sdk/extensions";
import { buildHeaders, buildRequestUrl, isConnectionError, type OpencodeFetcher, requestJson } from "./opencode-http";
import type { WithServerUrl } from "./opencode-server";

// The published SDK predates this optional host field.
const requestToken = (input: object) =>
  "invocationToken" in input && typeof input.invocationToken === "string" ? input.invocationToken : "";

const writeEnvironment = async (fetcher: OpencodeFetcher, url: string, directory: string, value?: string) => {
  const { OPENCODE_PASSWORD, PSTDIO_INVOCATION_TOKEN, PST_INVOCATION_TOKEN, ...variables } = process.env;
  // Neither server diagnostics nor transport errors may echo a credential.
  try {
    const { response } = await requestJson((endpoint, init) => fetcher(endpoint, { ...init, redirect: "error" }), url, {
      method: "PUT",
      headers: buildHeaders(directory),
      signal: AbortSignal.timeout(3000),
      // OpenCode replaces the whole environment. Preserve the same PATH and host access as ordinary shells.
      body: { variables: { ...variables, PSTDIO_INVOCATION_TOKEN: value } },
    });
    if (response.status === 204) return;
  } catch (error) {
    if (isConnectionError(error)) throw new Error("OpenCode environment fetch failed.");
  }
  throw new Error("OpenCode could not set the session tool environment.");
};

type RequestInput = {
  cwd?: string;
  bindCli?: (providerPid: number) => Promise<void>;
};

type Shell = { pid: number; status: string; metadata?: { sessionID?: string }; time?: { started: number } };

const runningShells = async (fetcher: OpencodeFetcher, url: string, directory: string) => {
  const { response, parsed } = await requestJson<{ data: Shell[] }>(
    (endpoint, init) => fetcher(endpoint, { ...init, redirect: "error" }),
    url,
    { method: "GET", headers: buildHeaders(directory), signal: AbortSignal.timeout(1200) },
  );
  if (!response.ok || !Array.isArray(parsed?.data)) throw new Error("OpenCode shell lookup failed.");
  return parsed.data;
};

export const createRequestEnvironment = (fetcher: OpencodeFetcher, withServerUrl: WithServerUrl) => {
  // Only share concurrent checks for the same peer. Another shell can start mid-lookup.
  const lookups = new Map<string, Promise<Shell[]>>();
  const shells = (base: string, directory: string, pids: number[]) => {
    const url = buildRequestUrl(base, "/api/shell", directory);
    const key = JSON.stringify([url, pids]);
    const pending = lookups.get(key);
    if (pending) return pending;
    const request = runningShells(fetcher, url, directory).finally(() => lookups.delete(key));
    lookups.set(key, request);
    return request;
  };
  const active = new Map<string, string | undefined>();
  const checkServer = (id: string, base: string) => {
    const prepared = active.get(id);
    if (prepared && prepared !== base) throw new Error("OpenCode restarted before receiving this request.");
  };
  const dirty = new Set<string>();

  const withRequest = async (
    input: RequestInput,
    run: (
      prepare: (id: string, deferBinding?: boolean) => Promise<void>,
      bind: () => Promise<void>,
    ) => Promise<HarnessSession>,
  ) => {
    const directory = input.cwd?.trim() || process.cwd();
    let ownsCliShell: ((pids: number[]) => Promise<boolean>) | undefined;
    let sessionId: string | undefined;
    let clear = () => Promise.resolve();
    let clearing: Promise<void> | undefined;
    let bind = () => Promise.resolve();
    const prepare = async (id: string, deferBinding = false) => {
      if (active.has(id)) throw new Error("OpenCode already has an active request for this session.");
      active.set(id, undefined);
      sessionId = id;
      const token = requestToken(input);
      if (!token && !input.bindCli && !dirty.has(id)) return;
      await withServerUrl(async (baseUrl, owned) => {
        if (!owned) throw new Error("OpenCode requires an owned server for task credentials.");
        active.set(id, baseUrl);
        const url = buildRequestUrl(baseUrl, `/api/session/${encodeURIComponent(id)}/environment`, directory);
        if (input.bindCli && owned.pid) {
          // Replace the server environment so shells inherit neither its password nor a task credential.
          await writeEnvironment(fetcher, url, directory);
          dirty.delete(id);
          const since = Date.now();
          let live = true;
          clear = async () => {
            live = false;
          };
          ownsCliShell = async (pids) => {
            if (!live || !owned.running) return false;
            const rows = await shells(baseUrl, directory, pids);
            return (
              live &&
              owned.running &&
              rows.some(
                (shell) =>
                  shell.status === "running" &&
                  pids.includes(shell.pid) &&
                  shell.metadata?.sessionID === id &&
                  (shell.time?.started ?? 0) > since,
              )
            );
          };
          const register = input.bindCli;
          const pid = owned.pid;
          bind = () => register(pid);
          if (!deferBinding) await bind();
          return;
        }
        dirty.add(id);
        const write = async (value: string) => {
          if (!owned.running) throw new Error("OpenCode environment fetch failed.");
          await writeEnvironment(fetcher, url, directory, value);
        };
        // Keep only the native ID on a failed clear. A later anonymous request must clear it first.
        clear = () =>
          (clearing ??= write("")
            .then(() => {
              dirty.delete(id);
            })
            .catch(() => {}));
        await write(token);
      });
    };
    const release = async () => {
      await clear();
      if (sessionId) active.delete(sessionId);
    };
    try {
      const session = await run(prepare, () => bind());
      const steer = session.steer;
      const done = session.done.finally(release);
      return {
        ...session,
        ownsCliShell,
        done,
        stop: async () => {
          // The host may resume as soon as stop returns. Leave turn errors on done.
          await Promise.all([session.stop(), clear(), done.catch(() => {})]);
        },
        steer:
          steer &&
          (async (steering: Parameters<typeof steer>[0]) => {
            // The host suspends calls during steering and revokes unless definitively refused.
            let rejected = false;
            try {
              const result = await steer(steering);
              rejected = result.status === "rejected";
              return result;
            } finally {
              if (!rejected) await clear();
            }
          }),
      };
    } catch (error) {
      await release();
      throw error;
    }
  };
  return { withRequest, checkServer };
};
