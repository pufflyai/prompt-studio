import { commandRef, type ExtensionContextBase, type ResourceAnchor, type ResourceRef } from "@pstdio/sdk/extensions";
import { changeTicketRecord, ticketRecords } from "./ticket-records";
import type { Ticket } from "./types";

const github = commandRef.forExtension({ publisher: "pstdio", name: "github" });
const importPr = github<{ url: string }, ResourceRef>("pull-requests.import");
type Context = Pick<ExtensionContextBase, "commands" | "resources" | "storage" | "extensionId" | "projectId">;
export const ticketReference = (ctx: Pick<Context, "extensionId" | "projectId">, id: string) => ({
  type: "ticket",
  id,
  extensionId: ctx.extensionId,
  projectId: ctx.projectId,
});
export const isPullRequest = (ref: ResourceRef) => ref.extensionId === "pstdio.github" && ref.type === "pull-request";

export const legacyPullRequestOrder = (ref: ResourceRef) =>
  `${ref.metadata?.plannerLinkedAt ?? ""}:${ref.metadata?.plannerLinkId ?? ""}`;

export const isLegacyPullRequestLink = (link: NonNullable<Ticket["reviewLinks"]>[number]) =>
  link.provider === "github" && link.kind === "pull_request";

// Save each relationship before removing its legacy representation. A disabled provider leaves the old URLs intact.
export const migratePullRequestLinks = async (ctx: Context, ticket: Pick<Ticket, "id">) => {
  const stored = await ticketRecords(ctx.storage).get(ticket.id);
  let changed = false;
  for (const link of stored?.reviewLinks?.filter(isLegacyPullRequestLink) ?? []) {
    try {
      const outcome = await ctx.commands.execute(importPr, { params: { url: link.url } });
      if (!outcome.ok) {
        if (outcome.code === "command_not_found") return { changed, providerMissing: true };
        continue;
      }
      const source = ticketReference(ctx, ticket.id);
      let cursor: string | undefined;
      let existing: ResourceAnchor | undefined;
      do {
        const page = await ctx.resources.queryAnchors({ resource: source, limit: 100, cursor });
        existing = page.items
          .map(({ target }) => target)
          .find((target) => isPullRequest(target) && target.id === outcome.value.id);
        cursor = page.nextCursor ?? undefined;
      } while (!existing && cursor);
      const order = `${link.createdAt}:${link.id}`;
      // Existing canonical choices win over arriving legacy data. Only migrate new links or refresh their own provenance.
      if (!existing || (existing.metadata?.plannerLinkedAt && legacyPullRequestOrder(existing) < order)) {
        const reference = existing ?? { ...outcome.value, role: "result" as const };
        await ctx.resources.addAnchors(source, [
          {
            ...reference,
            metadata: {
              ...reference.metadata,
              plannerLinkedAt: link.createdAt,
              plannerLinkId: link.id,
              reviewTitle: link.title,
            },
          },
        ]);
      }
      await changeTicketRecord(ctx.storage, ticket.id, (current) => ({
        ...current,
        reviewLinks: current.reviewLinks?.filter((saved) => saved.id !== link.id),
      }));
      changed = true;
    } catch {
      /* Keep the legacy URL available until the provider and relationship service recover. */
    }
  }
  return { changed, providerMissing: false };
};
