import type { ExtensionContextBase, SessionHistoryQuery } from "@pstdio/sdk/extensions";
import { sessionBrowser } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentKind, loadAgent, requireDevice } from "./profiles";
import { hash } from "./runs";
import { limitPage } from "./storage";

const cursorSchema = z.strictObject({
  version: z.literal(1),
  scope: z.string(),
  before: z.iso.datetime(),
  sessionCursor: z.string().max(16384).optional(),
  historyCursor: z.string().max(16384).optional(),
});
export const recallSchema = z.strictObject({
  agentId: z.string().min(1),
  query: z.string().max(1000).optional(),
  createdFrom: z.iso.datetime().optional(),
  createdTo: z.iso.datetime().optional(),
  outcome: z.enum(["completed", "failed", "cancelled"]).optional(),
  limit: z.number().optional(),
  maxBytes: z.number().int().min(1).max(65536).optional(),
  cursor: z.string().max(50000).optional(),
});
export type RecallInput = z.input<typeof recallSchema>;

function decodeCursor(cursor: string, scope: string) {
  try {
    const parsed = cursorSchema.parse(JSON.parse(atob(cursor)));
    if (parsed.scope !== scope) throw new Error();
    return parsed;
  } catch {
    throw new Error("stale_recall_cursor: Restart recall with the current agent and filters.");
  }
}
const encodeCursor = (cursor: z.infer<typeof cursorSchema>) => btoa(JSON.stringify(cursor));

export async function recallAgent(ctx: ExtensionContextBase, input: RecallInput) {
  const request = recallSchema.parse(input);
  const { agent } = await loadAgent(ctx.storage, request.agentId);
  await requireDevice(ctx, agent);
  const limit = limitPage(request.limit);
  if (!ctx.sessions.history?.search) {
    return {
      available: false,
      code: "bounded_history_unavailable",
      coverage: "unavailable" as const,
      items: [],
      nextCursor: null,
      unavailable: [],
      scannedBytes: 0,
    };
  }
  const scope = await hash(
    JSON.stringify([
      ctx.projectId,
      ctx.extensionId,
      agent.id,
      request.query,
      request.createdFrom,
      request.createdTo,
      request.outcome,
      limit,
      request.maxBytes,
    ]),
  );
  const cursor = request.cursor ? decodeCursor(request.cursor, scope) : undefined;
  const before = cursor?.before ?? new Date().toISOString();
  // Re-resolve membership for every continuation; caller-provided session IDs are never trusted.
  const sessions = await ctx.sessions.query({
    anchor: { type: agentKind, id: agent.id, extensionId: ctx.extensionId, projectId: ctx.projectId },
    limit: 50,
    cursor: cursor?.sessionCursor,
    createdTo: before,
    includeArchived: true,
  });
  const selection = { sessionIds: sessions.items.map(({ id }) => id) };
  const query: SessionHistoryQuery = {
    selection,
    limit,
    maxBytes: request.maxBytes,
    query: request.query,
    createdFrom: request.createdFrom,
    createdTo: request.createdTo,
    outcome: request.outcome,
    cursor: cursor?.historyCursor,
  };
  const result = selection.sessionIds.length
    ? await ctx.sessions.history.search(query)
    : { items: [], nextCursor: null, coverage: "complete" as const, unavailable: [], scannedBytes: 0 };
  let nextCursor: string | null = null;
  if (result.nextCursor)
    nextCursor = encodeCursor({
      version: 1,
      scope,
      before,
      sessionCursor: cursor?.sessionCursor,
      historyCursor: result.nextCursor,
    });
  else if (sessions.nextCursor)
    nextCursor = encodeCursor({ version: 1, scope, before, sessionCursor: sessions.nextCursor });
  return {
    ...result,
    available: true,
    capability: "bounded-saved-history",
    // Coverage describes this bounded selection, never an assertion about all native history.
    selection: { count: selection.sessionIds.length, limit: 50 },
    nextCursor,
    items: result.items.map((hit) => ({
      ...hit,
      source: {
        kind: "page" as const,
        page: sessionBrowser.pages.session,
        resource: {
          type: "session",
          id: hit.sessionId,
          extensionId: "pstdio",
          projectId: ctx.projectId,
        },
      },
    })),
  };
}
