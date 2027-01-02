import type { SessionsResponse } from "@opencode/client";
import { buildHeaders, buildRequestUrl, type OpencodeFetcher, requestJson, requireResponseOk } from "./opencode-http";
import type { WithServerUrl } from "./opencode-server";
export const sessionListing =
  (fetcher: OpencodeFetcher, withServerUrl: WithServerUrl) =>
  (directory: string, cursor: string | undefined, signal: AbortSignal) =>
    withServerUrl(
      async (baseUrl) => {
        const url = new URL(buildRequestUrl(baseUrl, "/api/session", directory));
        url.searchParams.set("directory", directory);
        url.searchParams.set("archived", "false");
        if (cursor) url.searchParams.set("cursor", cursor);
        const { response, text, parsed } = await requestJson<SessionsResponse>(fetcher, url.href, {
          method: "GET",
          headers: buildHeaders(directory),
          signal,
        });
        requireResponseOk(response, text, "OpenCode listSessions failed");
        if (!parsed) throw new Error("OpenCode returned invalid sessions.");
        return {
          sessions: parsed.data
            .filter((s) => s.location.directory === directory)
            .map((s) => ({
              agentSessionId: s.id,
              title: s.title,
              updatedAt: new Date(s.time.updated).toISOString(),
            })),
          nextCursor: parsed.cursor.next ?? undefined,
        };
      },
      { retry: true },
    );
