import type { HarnessSession } from "@pstdio/sdk/extensions";
import { buildHeaders, buildRequestUrl, isConnectionError, type OpencodeFetcher, requestJson } from "./opencode-http";
import type { WithServerUrl } from "./opencode-server";

// The published SDK predates this optional host field.
const requestToken = (input: object) =>
  "invocationToken" in input && typeof input.invocationToken === "string" ? input.invocationToken : "";

const writeEnvironment = async (fetcher: OpencodeFetcher, url: string, directory: string, value: string) => {
  // Neither server diagnostics nor transport errors may echo a credential.
  try {
    const { response } = await requestJson((endpoint, init) => fetcher(endpoint, { ...init, redirect: "error" }), url, {
      method: "PUT",
      headers: buildHeaders(directory),
      signal: AbortSignal.timeout(3000),
      // OpenCode replaces the whole environment. Preserve the same PATH and host access as ordinary shells.
      body: { variables: { ...process.env, PSTDIO_INVOCATION_TOKEN: value } },
    });
    if (response.status === 204) return;
  } catch (error) {
    if (isConnectionError(error)) throw new Error("OpenCode environment fetch failed.");
  }
  throw new Error("OpenCode could not set the session tool environment.");
};

export const createRequestEnvironment = (fetcher: OpencodeFetcher, withServerUrl: WithServerUrl) => {
  const active = new Map<string, string | undefined>();
  const checkServer = (id: string, base: string) => {
    const prepared = active.get(id);
    if (prepared && prepared !== base) throw new Error("OpenCode restarted before receiving this request.");
  };
  const dirty = new Set<string>();

  const withRequest = async (
    input: { cwd?: string },
    run: (prepare: (id: string) => Promise<void>) => Promise<HarnessSession>,
  ) => {
    const directory = input.cwd?.trim() || process.cwd();
    let sessionId: string | undefined;
    let clear = () => Promise.resolve();
    let clearing: Promise<void> | undefined;
    const prepare = async (id: string) => {
      if (active.has(id)) throw new Error("OpenCode already has an active request for this session.");
      active.set(id, undefined);
      sessionId = id;
      const token = requestToken(input);
      if (!token && !dirty.has(id)) return;
      dirty.add(id);
      await withServerUrl(async (baseUrl, owned) => {
        if (!owned) throw new Error("OpenCode requires an owned server for task credentials.");
        active.set(id, baseUrl);
        const url = buildRequestUrl(baseUrl, `/api/session/${encodeURIComponent(id)}/environment`, directory);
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
      const session = await run(prepare);
      const steer = session.steer;
      const done = session.done.finally(release);
      return {
        ...session,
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
