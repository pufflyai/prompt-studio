import {
  defineCommand,
  type ExtensionContextBase,
  type LinkedResourceResolution,
  params,
  type ResourceRef,
  resourceKey,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { readSessionTickets } from "./activity-tickets";
import { ownedAgent } from "./commands";
import { agentRef } from "./profiles";

const resolveLimit = 100;

export interface LinkedResource {
  id: string;
  type: string;
  label: string;
  icon?: string;
  target: NonNullable<LinkedResourceResolution["target"]>;
}

const labelOf = ({ shorthand, label }: ResourceRef) => {
  if (shorthand && label && !label.includes(shorthand)) return `${shorthand} ${label}`;
  return label ?? shorthand;
};

async function relatedRefs(ctx: ExtensionContextBase, session: ResourceRef) {
  const refs: ResourceRef[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.resources.queryRelated({
      resources: [session],
      direction: "both",
      limit: resolveLimit,
      cursor,
    });
    refs.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return refs;
}

type Session = Awaited<ReturnType<ExtensionContextBase["sessions"]["query"]>>["items"][number];

/** Links saved on the session, then the tickets it changed. Supervisor's own records stay out. */
async function linkedRefs(ctx: ExtensionContextBase, { id, device }: Session) {
  const session = { type: "session", id, extensionId: "pstdio", projectId: ctx.projectId };
  const [links, tickets] = await Promise.all([
    relatedRefs(ctx, session),
    // This device has no activity for a session on another one.
    device ? [] : readSessionTickets(ctx, id),
  ]);
  const refs = new Map<string, ResourceRef>();
  for (const ref of [...links, ...tickets]) {
    if (ref.extensionId !== ctx.extensionId && !refs.has(resourceKey(ref))) refs.set(resourceKey(ref), ref);
  }
  refs.delete(resourceKey(session));
  return [...refs.values()];
}

/** Resources a person can open here. Deleted ones, and unnamed sessions from other devices, stay hidden. */
async function resolveLinked(ctx: ExtensionContextBase, refs: ResourceRef[]) {
  const found = new Map<string, LinkedResource>();
  const add = (resolutions: LinkedResourceResolution[]) => {
    for (const { resource, target } of resolutions) {
      const label = labelOf(resource);
      if (!target || !label) continue;
      const id = resourceKey(resource);
      found.set(id, { id, type: resource.type, label, icon: resource.icon, target });
    }
  };
  for (let offset = 0; offset < refs.length; offset += resolveLimit) {
    const batch = refs.slice(offset, offset + resolveLimit);
    add(await ctx.resources.resolveOpenings(batch, { includeWeb: true }));
    const unopened = batch.filter((ref) => !found.has(resourceKey(ref)));
    if (unopened.length) add(await ctx.resources.resolveMany(unopened, { includeWeb: true }));
  }
  return found;
}

export const activityResources = defineCommand({
  id: "ui.activity.resources",
  title: "Read resources linked to Supervisor conversations",
  params: { agentId: params.text({ required: true }), sessionIds: params.json({ required: true }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const ids = z.array(z.string()).min(1).max(12).parse(input.sessionIds);
    // Only this Supervisor's own conversations may show their links here.
    const { items } = await ctx.sessions.query({
      anchor: agentRef(ctx, agent),
      ids,
      includeArchived: true,
      limit: ids.length,
    });
    // One unreadable session must not hide the links of the others.
    const linked = await Promise.all(
      items.map(async (item) => ({ sessionId: item.id, refs: await linkedRefs(ctx, item).catch(() => null) })),
    );
    const unique = new Map(linked.flatMap(({ refs }) => (refs ?? []).map((ref) => [resourceKey(ref), ref] as const)));
    const resolved = await resolveLinked(ctx, [...unique.values()]);
    return linked.map(({ sessionId, refs }) => ({
      sessionId,
      resources: refs?.flatMap((ref) => resolved.get(resourceKey(ref)) ?? []) ?? null,
    }));
  },
});
