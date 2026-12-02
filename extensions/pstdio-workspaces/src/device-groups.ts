import type { AccountDevice, ExtensionWorkspace, KanbanRendererEnumOption } from "@pstdio/sdk/extensions";
import { l10n } from "@pstdio/sdk/extensions";
import { groupDevices } from "./model";
import { workspaceCommands } from "./refs";

export const deviceGroupAttribute = "deviceGroup";

export type Device = Pick<AccountDevice, "id" | "name" | "online" | "current" | "lastSeenAt">;

const collectDevices = (registered: ReadonlyMap<string, Device>, workspaces: ExtensionWorkspace[]) => {
  const devices = new Map(registered);
  for (const { device, updatedAt = "" } of workspaces) {
    if (!device || registered.has(device.id)) continue;
    const previous = devices.get(device.id);
    if (previous && previous.lastSeenAt >= updatedAt) continue;
    devices.set(device.id, { id: device.id, name: device.name, current: false, online: false, lastSeenAt: updatedAt });
  }
  return groupDevices([...devices.values()]);
};

const deviceLabel = (device: Device, sameName: string[]) => {
  if (sameName.length < 2) return device.name;
  const shortId = device.id.slice(0, 8);
  const suffix = sameName.some((id) => id !== device.id && id.startsWith(shortId)) ? device.id : shortId;
  return `${device.name} (${suffix})`;
};

export const workspaceDeviceGroups = (
  registered: Device[],
  workspaces: ExtensionWorkspace[],
  rosterAvailable: boolean,
) => {
  const registeredById = new Map(registered.map((device) => [device.id, device]));
  const ordered = collectDevices(registeredById, workspaces);
  const idsByName = new Map<string, string[]>();
  for (const device of ordered) {
    const ids = idsByName.get(device.name);
    if (ids) ids.push(device.id);
    else idsByName.set(device.name, [device.id]);
  }

  const deviceOptions: KanbanRendererEnumOption[] = [];
  const groupOptions = new Map<string, KanbanRendererEnumOption>();
  const groupIdByDevice = new Map<string, string>();
  for (const device of ordered) {
    const sameName = idsByName.get(device.name) ?? [];
    const option = {
      value: device.id,
      label: deviceLabel(device, sameName),
      icon: "monitor",
    };
    deviceOptions.push(option);

    // A name can organize history, but workspace ownership always stays with its original device ID.
    const historical = rosterAvailable && !registeredById.has(device.id);
    const groupId = historical ? `history:${device.name}` : device.id;
    groupIdByDevice.set(device.id, groupId);
    if (groupOptions.has(groupId)) continue;

    if (historical) {
      groupOptions.set(groupId, {
        value: groupId,
        label: device.name,
        icon: "history",
        note: l10n("device.history", "Workspace history"),
      });
      continue;
    }

    groupOptions.set(groupId, {
      ...option,
      note: device.current && sameName.length > 1 ? l10n("device.current", "This device") : undefined,
      contextMenuActions: device.current
        ? [
            {
              id: "create",
              label: l10n("action.create", "Create workspace"),
              action: { kind: "command", target: { command: workspaceCommands.create } },
            },
          ]
        : undefined,
    });
  }
  return { deviceOptions, groupOptions: [...groupOptions.values()], groupIdByDevice };
};
