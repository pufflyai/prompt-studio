import type { HarnessSession } from "@pstdio/sdk/extensions";
import { buildHeaders, buildRequestUrl, type OpencodeFetcher, requestJson } from "./opencode-http";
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
      body: { variables: { PSTDIO_INVOCATION_TOKEN: value } },
    });
    if (response.status === 204) return;
  } catch {}
  throw new Error("OpenCode could not set the session tool environment.");
};

export const createRequestEnvironment = (fetcher: OpencodeFetcher, withServerUrl: WithServerUrl) => {
  const active = new Set<string>();
  const dirty = new Set<string>();

  return async (input: { cwd?: string }, run: (prepare: (id: string) => Promise<void>) => Promise<HarnessSession>) => {
    const directory = input.cwd?.trim() || process.cwd();
    let sessionId: string | undefined;
    let clear = () => Promise.resolve();
    let clearing: Promise<void> | undefined;
    const prepare = async (id: string) => {
      if (active.has(id)) throw new Error("OpenCode already has an active request for this session.");
      active.add(id);
      sessionId = id;
      const token = requestToken(input);
      if (!token && !dirty.has(id)) return;
      dirty.add(id);
      await withServerUrl(async (baseUrl) => {
        const url = buildRequestUrl(baseUrl, `/api/session/${encodeURIComponent(id)}/environment`, directory);
        const write = (value: string) => writeEnvironment(fetcher, url, directory, value);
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
      return {
        ...session,
        done: session.done.finally(release),
        stop: async () => {
          await Promise.all([session.stop(), clear()]);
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
};
