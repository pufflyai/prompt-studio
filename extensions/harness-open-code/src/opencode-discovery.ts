import type { SessionsResponse } from "@opencode/client";
import { buildHeaders, buildRequestUrl, type OpencodeFetcher, requestJson, requireResponseOk } from "./opencode-http";
import type { WithServerUrl } from "./opencode-server";

export const createSessionDiscovery = (fetcher: OpencodeFetcher, withServerUrl: WithServerUrl) => ({
  listSessions: (directory: string, cursor: string | undefined, signal: AbortSignal) =>
    withServerUrl(
      async (baseUrl) => {
        const url = new URL(buildRequestUrl(baseUrl, "/api/session", directory));
        url.searchParams.set("directory", directory);
        url.searchParams.set("limit", "50");
        if (cursor) url.searchParams.set("cursor", cursor);
        const { response, text, parsed } = await requestJson<SessionsResponse>(fetcher, url.toString(), {
          method: "GET",
          headers: buildHeaders(directory),
          signal,
        });
        requireResponseOk(response, text, "OpenCode session.list failed");
        return {
          sessions: (parsed?.data ?? [])
            .filter((info) => info.location.directory === directory && !info.time.archived)
            .map((info) => ({
              agentSessionId: info.id,
              title: info.title,
              updatedAt: new Date(info.time.updated).toISOString(),
            })),
          nextCursor: parsed?.cursor.next ?? undefined,
        };
      },
      { retry: true },
    ),
});
