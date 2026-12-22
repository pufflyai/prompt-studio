import type { CommandContext, ExtensionContextBase, ResourceIdentity } from "@pstdio/sdk/extensions";
import { deriveTitle } from "../utils/derive-title";

export type TicketContext = Pick<ExtensionContextBase, "storage" | "resources"> &
  Partial<
    Pick<ExtensionContextBase, "activity" | "projectId" | "extensionId" | "sessions"> &
      Pick<CommandContext, "invocation">
  >;
type TicketIdentityInput = { id: string; content?: string };

// Native record text is already saved; read its title without a second text write.
export const ticketWithCurrentTitle = <T extends TicketIdentityInput>(ticket: T) => ({
  ...ticket,
  ...(ticket.content ? { title: deriveTitle(ticket.content) } : {}),
});

export const ticketWithIdentity = <T extends TicketIdentityInput>(ticket: T, identity: ResourceIdentity | null) => {
  if (!identity) throw new Error(`Core identity is missing for ticket "${ticket.id}"`);
  return {
    ...ticket,
    shorthand: identity.shorthand,
    ...(identity.aliases.length ? { aliases: identity.aliases } : {}),
  };
};

export const withTicketIdentity = async <T extends TicketIdentityInput>(ctx: TicketContext, ticket: T) =>
  ticketWithIdentity(ticket, await ctx.resources.identity({ kind: "ticket", id: ticket.id }));

// An older import may still lack its core number. Reads skip unresolved
// identities and writes require one. New tickets allocate both atomically.
export const readTicketIdentity = async <T extends TicketIdentityInput>(ctx: TicketContext, ticket: T) => {
  const identity = await ctx.resources.identity({ kind: "ticket", id: ticket.id });
  return identity ? ticketWithIdentity(ticketWithCurrentTitle(ticket), identity) : undefined;
};

export const withTicketIdentities = async <T extends TicketIdentityInput>(ctx: TicketContext, tickets: T[]) => {
  const result: ReturnType<typeof ticketWithIdentity<T>>[] = [];
  for (let offset = 0; offset < tickets.length; offset += 100) {
    const batch = tickets.slice(offset, offset + 100);
    const identities = await ctx.resources.identityMany({ kind: "ticket", ids: batch.map((ticket) => ticket.id) });
    batch.forEach((ticket, index) => {
      const identity = identities[index];
      if (identity) result.push(ticketWithIdentity(ticketWithCurrentTitle(ticket), identity));
    });
  }
  return result;
};
