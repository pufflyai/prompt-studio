import type { ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";

type HistoryPage = Awaited<ReturnType<ExtensionContextBase["sessions"]["history"]["read"]>>;
type Hit = HistoryPage["items"][number];
type Read = (cursor?: string, limit?: number) => Promise<HistoryPage>;

// The coverage flag applies to the whole page. When the receipt ends in a
// textless message, split an ambiguous page after the candidate to distinguish
// an earlier oversized message from an omitted later answer.
async function completeAfter(read: Read, cursor: string | undefined, page: HistoryPage, hit: Hit) {
  const offset = page.items.indexOf(hit);
  if (offset < 0) return false;
  const prefix = await read(cursor, offset + 1);
  if (prefix.items[offset]?.messageId !== hit.messageId) return false;
  let next = prefix.nextCursor;
  for (let i = 0; next && i < 8; i++) {
    const tail = await read(next, 1);
    if (tail.coverage !== "complete") return false;
    if (tail.items.length) return tail.items[0].role === "user";
    next = tail.nextCursor;
  }
  return !next;
}

function scanItems(page: HistoryPage, ids: string[], candidate?: Hit) {
  for (const hit of page.items) {
    if (candidate && hit.role === "user") return { candidate, boundary: true };
    if (hit.role === "assistant" && hit.excerpt.trim() && ids.includes(hit.messageId)) candidate = hit;
  }
  return { candidate, boundary: false };
}

async function lookup(read: Read, ids: string[]) {
  let cursor: string | undefined;
  let candidate: Hit | undefined;
  let ambiguous: { page: HistoryPage; cursor?: string } | undefined;
  for (let index = 0; index < 32; index++) {
    const page = await read(cursor);
    const result = scanItems(page, ids, candidate);
    if (result.candidate !== candidate) ambiguous = undefined;
    candidate = result.candidate;
    if (candidate && candidate.messageId === ids.at(-1)) return candidate;
    if (candidate && page.coverage !== "complete") ambiguous = { cursor, page };
    if (result.boundary || !page.nextCursor) {
      if (candidate && ambiguous && !(await completeAfter(read, ambiguous.cursor, ambiguous.page, candidate)))
        return null;
      return candidate;
    }
    cursor = page.nextCursor;
  }
  return null;
}

export function activityHistory(ctx: ExtensionContextBase) {
  // Share each cursor across the batch and release pages with the command.
  const pages = new Map<string, Promise<HistoryPage>>();
  return async ({ sessionId, assistantMessageIds }: SessionSubmissionReceipt) => {
    if (!ctx.sessions.history?.read) return null;
    const read: Read = (cursor, limit = 200) => {
      const key = JSON.stringify([sessionId, cursor, limit]);
      const reading = pages.get(key) ?? ctx.sessions.history.read({ sessionId, cursor, limit, maxBytes: 65536 });
      pages.set(key, reading);
      return reading;
    };
    const hit = await lookup(read, assistantMessageIds.slice(-16));
    return hit ? { text: hit.excerpt, truncated: hit.truncated, createdAt: hit.createdAt } : null;
  };
}
