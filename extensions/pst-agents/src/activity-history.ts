import type { ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";

type HistoryPage = Awaited<ReturnType<ExtensionContextBase["sessions"]["history"]["read"]>>;

type Hit = HistoryPage["items"][number];
function latestHit(ids: string[], hits: Map<string, Hit>, partial: boolean) {
  for (const id of ids.reverse()) {
    const hit = hits.get(id);
    if (hit) return { text: hit.excerpt, truncated: hit.truncated, createdAt: hit.createdAt };
    // An omitted later message may have contained the real answer.
    if (partial) return null;
  }
  return null;
}

function collectHits(page: HistoryPage, ids: string[], hits: Map<string, Hit>) {
  for (const hit of page.items) {
    if (hit.role === "user" && hits.size) return true;
    if (hit.role === "assistant" && hit.excerpt.trim() && ids.includes(hit.messageId)) hits.set(hit.messageId, hit);
  }
}

// Share a forward cursor across all turns of one conversation. Keep these
// pages only for the lifetime of the command, including when a read fails.
export function activityHistory(ctx: ExtensionContextBase) {
  const sessions = new Map<string, Map<string | undefined, Promise<HistoryPage>>>();
  return async ({ sessionId, assistantMessageIds }: SessionSubmissionReceipt) => {
    if (!ctx.sessions.history?.read) return null;
    const pages = sessions.get(sessionId) ?? new Map<string | undefined, Promise<HistoryPage>>();
    sessions.set(sessionId, pages);
    const ids = assistantMessageIds.slice(-16);
    const hits = new Map<string, HistoryPage["items"][number]>();
    let cursor: string | undefined;
    let partial = false;
    for (let index = 0; index < 32; index++) {
      const reading: Promise<HistoryPage> =
        pages.get(cursor) ?? ctx.sessions.history.read({ sessionId, cursor, limit: 200, maxBytes: 65536 });
      pages.set(cursor, reading);
      const page = await reading;
      const boundary = collectHits(page, ids, hits);
      if (hits.size && page.coverage !== "complete") partial = true;
      if (boundary || !page.nextCursor || hits.has(ids[ids.length - 1])) return latestHit(ids, hits, partial);
      cursor = page.nextCursor;
    }
    return null;
  };
}
