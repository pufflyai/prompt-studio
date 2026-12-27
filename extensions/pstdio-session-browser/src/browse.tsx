import { renderTreeRow, TreeAction } from "@pstdio/sdk/extensions/components";
import { pinSession } from "./session-pins";

const renderSessionRow = (sessionId: string, pinned: boolean) =>
  renderTreeRow(
    <TreeAction
      id="pin"
      label={pinned ? l10n("commands.unpin", "Unpin session") : l10n("commands.pin", "Pin session")}
      icon={pinned ? "pin-off" : "pin"}
      command={pinSession.ref}
      params={{ sessionId, pinned: !pinned }}
    />,
  );

import {
  defineCommandPaletteResource,
  type ExtensionContextBase,
  type ExtensionSession,
  type JsonObject,
  l10n,
  type TreeNode,
  type TreeRendererMoveParams,
  type TreeRendererPageParams,
  type TreeRendererQueryParams,
  type TreeViewSection,
  viewDataEvents,
  workbenchResourceKinds,
} from "@pstdio/sdk/extensions";
import { sessionBrowser } from "../refs";
import { create } from "./navigation";
import { sessionId, sessionResource, sessionTarget } from "./resource";
import { isNicknamePrefix, sessionNickname } from "./session-nickname";
import { readPinnedSessions, readSessionPins, setSessionPinned } from "./session-pins";

const pinnedSessionsGroupId = "pinned-sessions";
// TODO(SDK): set `canReorder: false` directly once the released SDK types it.
const fixedRow = { canReorder: false } as Partial<TreeNode>;
const historyDropId = "session-history-drop";

const sessionDayLabel = (date: Date) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const savedDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysAgo = Math.round((today.getTime() - savedDay.getTime()) / 86_400_000);
  if (daysAgo === 0) return l10n("sessions.today", "Today");
  if (daysAgo === 1) return l10n("sessions.yesterday", "Yesterday");
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
};
// Keep date groups aligned with the public query's lastActivity ordering.
const sessionActivityDate = (session: ExtensionSession) =>
  new Date(
    Math.max(
      ...[session.createdAt, session.updatedAt, session.lastRequestStarted, session.lastRequestEnded]
        .filter((timestamp) => timestamp != null)
        .map((timestamp) => Date.parse(timestamp)),
    ),
  );
function starterTag(session: ExtensionSession) {
  if (!("startedBy" in session)) return;
  if (session.startedBy === "automation")
    return [{ id: "automation", icon: "clock", label: "", tooltip: "Started by an automation" }];
  if (session.startedBy === "agent")
    return [{ id: "agent", icon: "bot", label: "", tooltip: "Started by another agent" }];
}

const sessionNodes = (
  ctx: ExtensionContextBase,
  sessions: Awaited<ReturnType<typeof ctx.sessions.query>>["items"],
  pinned: boolean,
  side: boolean,
) => {
  const nodes: TreeNode[] = [];
  let date = "";
  for (const session of sessions) {
    const activityDate = sessionActivityDate(session);
    const day = activityDate.toLocaleDateString(undefined, {
      dateStyle: "medium",
    });
    if (!pinned && day !== date) {
      date = day;
      nodes.push({
        id: `date:${date}`,
        label: sessionDayLabel(activityDate),
        canDrop: true,
        ...fixedRow,
        disabled: true,
      });
    }
    const resource = sessionResource(session, ctx.projectId);
    nodes.push({
      id: session.id,
      label: session.title,
      icon: resource.icon,
      iconColor: resource.iconColor,
      tags: starterTag(session),
      resource,
      canDrag: true,
      metadata: { reorderPreview: pinned },
      canDrop: true,
      // History follows activity order: a drop there only unpins and never moves a session to another day.
      ...(pinned ? {} : fixedRow),
      ...renderSessionRow(session.id, pinned),
      // The widget and workspace lists open sessions beside the current page.
      target: side
        ? { kind: "panel", panel: sessionBrowser.panels.conversation, resource, open: "preview" }
        : sessionTarget(resource),
    });
  }
  return nodes;
};
const sessionScope = (input: TreeRendererQueryParams) => ({
  workspaceId: input.renderer.resource?.type === "workspace" ? input.renderer.resource.id : undefined,
  filter: input.filter?.trim() || undefined,
});

const queryPage = (ctx: ExtensionContextBase, input: TreeRendererQueryParams, cursor?: string) => {
  const { workspaceId, filter } = sessionScope(input);
  return ctx.sessions.query({
    limit: 50,
    orderBy: "lastActivity",
    workspaceId,
    search: filter,
    ...(cursor ? { cursor } : {}),
  });
};
export const browsePage = async (ctx: ExtensionContextBase, input: TreeRendererPageParams, widget = false) => {
  const scope = sessionScope(input);
  const side = widget || Boolean(scope.workspaceId);
  if (input.cursor.startsWith("pinned:")) {
    const page = await readPinnedSessions(ctx, { ...scope, cursor: input.cursor.slice(7) });
    return {
      nodes: sessionNodes(ctx, page.items, true, side),
      nextCursor: page.nextCursor ? `pinned:${page.nextCursor}` : undefined,
    };
  }
  const page = await queryPage(ctx, input, input.cursor);
  const pins = await readSessionPins(ctx, page.items);
  const nodes = sessionNodes(
    ctx,
    page.items.filter((session) => !pins.get(session.id)),
    false,
    side,
  );
  return { nodes, nextCursor: page.nextCursor ?? undefined };
};
// Dropping next to a pinned session pins or reorders the dragged one there; dropping anywhere
// outside Pinned, including the empty tree background, unpins it.
export const pinDroppedSession = async (
  ctx: ExtensionContextBase,
  { source, target, position }: TreeRendererMoveParams,
) => {
  const id = sessionId(source.resource);
  if (!id || !source.canDrag || source.id === target?.id) return;
  if (target && !target.canDrop) return;
  const targetId = sessionId(target?.resource);
  if (
    target &&
    !targetId &&
    target.id !== historyDropId &&
    target.id !== pinnedSessionsGroupId &&
    !target.id.startsWith("date:")
  )
    return;
  const pins = await readSessionPins(ctx, targetId ? [{ id }, { id: targetId }] : [{ id }]);
  if (target?.id === pinnedSessionsGroupId) return setSessionPinned(ctx, { sessionId: id, pinned: true });
  if (targetId && pins.get(targetId)) {
    const placement = position === "before" ? { before: targetId } : { after: targetId };
    return setSessionPinned(ctx, { sessionId: id, pinned: true, placement });
  }
  if (pins.get(id)) await setSessionPinned(ctx, { sessionId: id, pinned: false });
};
export const browseHeader = async (input: { renderer: { resource?: { type: string; id: string } } }) => {
  const workspaceId = input.renderer.resource?.type === "workspace" ? input.renderer.resource.id : undefined;
  return {
    items: [
      {
        id: "new",
        label: l10n("commands.new", "New session"),
        icon: "plus",
        action: {
          kind: "command" as const,
          target: {
            command: create.ref,
            params: { ...(workspaceId ? { workspaceId } : {}), side: true } as JsonObject,
          },
        },
      },
    ],
  };
};
export const browse = async (
  ctx: ExtensionContextBase,
  input: TreeRendererQueryParams,
  widget = false,
): Promise<TreeViewSection[]> => {
  const scope = sessionScope(input);
  const { workspaceId } = scope;
  const side = widget || Boolean(workspaceId);
  const pinned = await readPinnedSessions(ctx, { ...scope, history: queryPage(ctx, input) });
  const nextCursor = pinned.historyCursor;
  const nodes = sessionNodes(ctx, pinned.history, false, side);
  const pinnedNodes = sessionNodes(ctx, pinned.items, true, side);
  const hasHistory = Boolean(nodes.length || nextCursor || pinnedNodes.length || pinned.nextCursor);
  const history: TreeNode[] =
    pinnedNodes.length && !nodes.length && !nextCursor
      ? [
          {
            id: historyDropId,
            label: l10n("sessions.unpinnedEmpty", "No other sessions"),
            rowVariant: "empty-state",
            tone: "muted",
            disabled: true,
            canDrop: true,
            ...fixedRow,
          },
        ]
      : nodes;
  let visibleNodes: TreeNode[] = hasHistory ? history : [];
  if (workspaceId)
    visibleNodes = [
      {
        id: "workspace-sessions",
        label: l10n("sessions.title", "Sessions"),
        collapsible: true,
        canHide: true,
        children: history,
        nextCursor,
        actions: [
          {
            id: "new",
            label: l10n("commands.new", "New session"),
            icon: "plus",
            command: create.ref,
            params: { workspaceId, side: true },
          },
        ],
      },
    ];
  return [
    ...(hasHistory
      ? [
          {
            id: "pinned",
            label: l10n("sessions.pinned", "Pinned"),
            collapsible: false,
            nodes: pinnedNodes.length
              ? pinnedNodes
              : [
                  // Stays a drop target so a session can be pinned into the empty group.
                  {
                    id: pinnedSessionsGroupId,
                    label: l10n("sessions.pinnedEmpty", "No pinned sessions"),
                    icon: "pin",
                    rowVariant: "empty-state" as const,
                    tone: "muted" as const,
                    disabled: true,
                    canDrop: true,
                    ...fixedRow,
                  },
                ],
            nextCursor: pinned.nextCursor ? `pinned:${pinned.nextCursor}` : undefined,
          },
        ]
      : []),
    {
      id: "sessions",
      // The widget's popover header already shows "Sessions" and New session.
      ...(widget
        ? {}
        : {
            label: l10n("sessions.title", "Sessions"),
            actions: [
              {
                id: "new",
                label: l10n("commands.new", "New session"),
                icon: "plus",
                command: create.ref,
                params: workspaceId ? { workspaceId } : {},
              },
            ],
          }),
      collapsible: false,
      ...(workspaceId ? {} : { emptyState: { title: l10n("sessions.empty", "No sessions yet") } }),
      nodes: visibleNodes,
      nextCursor: workspaceId ? undefined : nextCursor,
    },
  ];
};
/** The experimental status-bar widget lists the same sessions but opens them in the Side panel. */
export const browseWidget = (ctx: ExtensionContextBase, input: TreeRendererQueryParams) => browse(ctx, input, true);
export const browseWidgetPage = (ctx: ExtensionContextBase, input: TreeRendererPageParams) =>
  browsePage(ctx, input, true);
export const search = defineCommandPaletteResource({
  id: "sessions",
  title: l10n("sessions.title", "Sessions"),
  resourceKind: workbenchResourceKinds.session,
  refreshEvents: [viewDataEvents.sessionsChanged],
  async query(ctx, input) {
    const query = input.query.trim().toLowerCase();
    // The public search index covers titles. Only a possible nickname needs
    // an activity-ordered scan. A full name can collide, so keep exact hits first.
    const byNickname = isNicknamePrefix(query);
    const exact: ExtensionSession[] = [];
    const matches: ExtensionSession[] = [];
    const collect = (session: ExtensionSession) => {
      const name = sessionNickname(session.id);
      if (name === query) exact.push(session);
      else if (
        matches.length < input.limit &&
        (!byNickname || name.startsWith(query) || session.title.toLowerCase().includes(query))
      )
        matches.push(session);
    };
    let cursor: string | undefined;
    const searchExact = byNickname && query.includes("-");
    do {
      if ("signal" in ctx && ctx.signal instanceof AbortSignal) ctx.signal.throwIfAborted();
      const page = await ctx.sessions.query({
        limit: byNickname ? 200 : Math.min(200, input.limit - matches.length),
        orderBy: "lastActivity",
        search: byNickname ? undefined : query || undefined,
        ...(cursor ? { cursor } : {}),
      });
      page.items.forEach(collect);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && exact.length < input.limit && (matches.length < input.limit || searchExact));
    return {
      items: [...exact, ...matches].slice(0, input.limit).map((session) => {
        const resource = sessionResource(session, ctx.projectId);
        return {
          id: session.id,
          label: resource.label,
          icon: resource.icon,
          target: sessionTarget(resource),
        };
      }),
    };
  },
});
