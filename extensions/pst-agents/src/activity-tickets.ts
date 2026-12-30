import type { ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";

type SessionEvent = Awaited<ReturnType<ExtensionContextBase["sessions"]["listActivity"]>>["items"][number];

/** Planner changes among these events, with the ticket each one changed. */
function ticketChanges(ctx: ExtensionContextBase, events: SessionEvent[]) {
  return events.flatMap((event) => {
    const metadata = event.payloadJson.metadata;
    if (!metadata || typeof metadata !== "object" || !("kind" in metadata) || metadata.kind !== "planner.ticket-change")
      return [];
    const related = event.payloadJson.related;
    const ticket: ResourceRef | undefined = Array.isArray(related)
      ? related.find(
          (ref) =>
            ref?.type === "ticket" &&
            ref.extensionId === "pstdio.planner" &&
            ref.projectId === ctx.projectId &&
            typeof ref.id === "string",
        )
      : undefined;
    return [{ event, ticket }];
  });
}

/** Every ticket this session changed. Throws when its activity cannot be read. */
export async function readSessionTickets(ctx: ExtensionContextBase, sessionId: string) {
  const tickets = new Map<string, ResourceRef>();
  let cursor: string | undefined;
  do {
    const page = await ctx.sessions.listActivity(sessionId, { eventType: "extension.command", limit: 100, cursor });
    for (const { ticket } of ticketChanges(ctx, page.items)) if (ticket) tickets.set(ticket.id, ticket);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return [...tickets.values()];
}

export async function readSessionActions(ctx: ExtensionContextBase, sessionId: string) {
  try {
    const page = await ctx.sessions.listActivity(sessionId, { eventType: "extension.command", limit: 50 });
    return ticketChanges(ctx, page.items).map(({ event, ticket }) => ({
      id: event.id,
      summary: event.summary,
      createdAt: event.createdAt,
      href: ticket
        ? `pst://extension-resource/ticket/${encodeURIComponent(ticket.id)}?extensionId=pstdio.planner&projectId=${encodeURIComponent(ctx.projectId)}`
        : undefined,
    }));
  } catch {
    return [];
  }
}
