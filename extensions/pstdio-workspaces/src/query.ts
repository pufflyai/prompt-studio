import type {
  ExtensionContextBase,
  ExtensionSession,
  KanbanRendererAttributeDescriptor,
  ResourceListRendererRow,
} from "@pstdio/sdk/extensions";
import { l10n, resourceKey, sessionStatusPresentation } from "@pstdio/sdk/extensions";
import { type Device, deviceGroupAttribute, workspaceDeviceGroups } from "./device-groups";
import { sessionTarget, workspaceKind, workspaceResource, workspaceTarget } from "./model";
import { relatedChips } from "./related-chips";

export const listSessions = async (ctx: ExtensionContextBase, workspaceId?: string) => {
  const items: ExtensionSession[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.sessions.query({ workspaceId, limit: 200, cursor });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
};
const readDevices = async (ctx: ExtensionContextBase) => {
  const local = await ctx.workspaces.getDevice();
  const roster = await ctx.account.devices().catch(() => undefined);
  const devices: Device[] = [...(roster ?? [])];
  if (!devices.some((device) => device.id === local.deviceId))
    devices.push({
      id: local.deviceId,
      name: local.deviceName,
      online: true,
      current: true,
      lastSeenAt: new Date().toISOString(),
    });
  return { local, devices, rosterAvailable: roster !== undefined };
};
export const sessionRows = (sessions: ExtensionSession[], projectId: string): ResourceListRendererRow[] =>
  sessions.map((session) => {
    const presentation = sessionStatusPresentation(session);
    const target = sessionTarget(session, projectId);
    return {
      id: session.id,
      title: session.title || "Session",
      icon: presentation.icon,
      target,
      // Session actions read the status, for example to explain why a running one cannot be deleted.
      resource: { ...target.resource!, ...presentation, metadata: { status: session.status } },
      attributes: { status: session.status, harness: session.agent ?? "", date: session.createdAt },
    };
  });
export const queryWorkspaces = async (ctx: ExtensionContextBase) => {
  const [workspaces, { local, devices, rosterAvailable }] = await Promise.all([
    ctx.workspaces.list(),
    readDevices(ctx),
  ]);
  const { deviceOptions, groupOptions, groupIdByDevice } = workspaceDeviceGroups(devices, workspaces, rosterAvailable);
  const deviceLabel = l10n("device.label", "Device");
  const attributes: KanbanRendererAttributeDescriptor[] = [
    { id: "device", label: deviceLabel, filterable: true, type: { kind: "enum", options: deviceOptions } },
    { id: deviceGroupAttribute, label: deviceLabel, groupable: true, type: { kind: "enum", options: groupOptions } },
    {
      id: "type",
      label: "Type",
      filterable: true,
      groupable: true,
      displayable: true,
      type: {
        kind: "enum",
        options: [
          { value: "Git worktree", label: "Git worktree" },
          { value: "Folder", label: "Folder" },
          { value: "Remote", label: "Remote" },
        ],
      },
    },
    {
      id: "tickets",
      label: "Related",
      displayable: true,
      type: { kind: "string" },
      display: { kind: "badge-list", itemsAttributeId: "related" },
    },
    { id: "date", label: "Created", sortable: true, displayable: true, type: { kind: "date" } },
  ];
  const links: Awaited<ReturnType<typeof ctx.resources.queryAnchorsMany>>["items"] = [];
  for (let index = 0; index < workspaces.length; index += 100) {
    let cursor: string | undefined;
    do {
      const page = await ctx.resources.queryAnchorsMany({
        resources: workspaces
          .slice(index, index + 100)
          .map((workspace) => workspaceResource(workspace, ctx.project.id)),
        direction: "outgoing",
        limit: 100,
        cursor,
      });
      links.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }
  const refs = [...new Map(links.map((link) => [resourceKey(link.target), link.target])).values()];
  const related: Awaited<ReturnType<typeof ctx.resources.resolveOpenings>> = [];
  for (let index = 0; index < refs.length; index += 100)
    related.push(...(await ctx.resources.resolveOpenings(refs.slice(index, index + 100), { includeWeb: true })));
  const rows: ResourceListRendererRow[] = workspaces.map((workspace) => {
    const device = workspace.device?.id ?? local.deviceId;
    return {
      id: workspace.id,
      title: workspace.name || workspace.shorthand || workspace.id,
      icon: workspaceResource(workspace, ctx.project.id).icon,
      target: workspaceTarget(workspace, ctx.project.id),
      resource: workspaceResource(workspace, ctx.project.id),
      attributes: {
        id: workspace.shorthand ?? workspace.id,
        device,
        [deviceGroupAttribute]: groupIdByDevice.get(device) ?? device,
        type: workspaceKind(workspace),
        date: workspace.createdAt ?? "",
        related: relatedChips(
          links.filter((link) => link.source.id === workspace.id).map((link) => link.target),
          related,
        ),
      },
    };
  });
  return { rows, attributes };
};
