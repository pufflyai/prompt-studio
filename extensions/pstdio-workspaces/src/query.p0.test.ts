import { expect, test } from "bun:test";
import type { AccountDevice, ExtensionWorkspace } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { queryWorkspaces } from "./query";
import { workspacesView } from "./views";

const macName = "MacBook-Pro.local";
const localDevice = { id: "local", name: macName, online: true, current: true, lastSeenAt: "2026-12-01" };
const otherMac = { ...localDevice, id: "mac-other", current: false };
const olderMacs = ["mac-past-a", "mac-past-b", "mac-past-c"];
const projectFolder: ExtensionWorkspace = {
  id: "local-folder",
  name: "Project folder",
  isDefault: true,
  executionKind: "local",
};

const foreignFolder = (id: string, name = macName): ExtensionWorkspace => ({
  ...projectFolder,
  id: `${id}-folder`,
  device: { ownerId: "owner", id, name },
});

const query = (
  devices: Pick<AccountDevice, "id" | "name" | "online" | "current" | "lastSeenAt">[] | undefined,
  workspaces: ExtensionWorkspace[],
) =>
  queryWorkspaces({
    project: { id: "project" },
    workspaces: {
      getDevice: async () => ({ deviceId: localDevice.id, deviceName: localDevice.name }),
      list: async () => workspaces,
    },
    account: {
      devices: async () => {
        if (!devices) throw new Error("Cloud unavailable");
        return devices;
      },
    },
    resources: { queryAnchorsMany: async () => ({ items: [] }) },
  } as unknown as Parameters<typeof queryWorkspaces>[0]);

test("By device collects workspace history and distinguishes registered devices with the same name", async () => {
  const workspaces = [
    projectFolder,
    foreignFolder(otherMac.id),
    ...olderMacs.map((id) => foreignFolder(id)),
    foreignFolder("serenity", "Serenity"),
  ];
  const { rows, attributes } = await query([localDevice, otherMac], workspaces);
  const grouping = workspacesView.body.defaultSettings?.columnGrouping ?? "";
  const groupField = attributes.find((field) => field.id === grouping);
  const deviceField = attributes.find((field) => field.id === "device");
  if (groupField?.type.kind !== "enum" || deviceField?.type.kind !== "enum") throw new Error("Missing device options");

  const groups = groupField.type.options.map((option) => ({
    ...option,
    workspaceIds: rows.filter((row) => row.attributes[grouping] === option.value).map((row) => row.id),
  }));
  expect(groups).toHaveLength(4);
  const [local, remote, history, serenity] = groups;
  expect(new Set(groups.map((group) => group.label)).size).toBe(4);
  expect(local).toMatchObject({
    value: localDevice.id,
    workspaceIds: [projectFolder.id],
    contextMenuActions: [{ id: "create" }],
  });
  expect(remote).toMatchObject({ value: otherMac.id, workspaceIds: [workspaces[1].id] });
  expect(history).toMatchObject({
    note: { $l10n: "device.history" },
    workspaceIds: olderMacs.map((id) => `${id}-folder`),
  });
  expect(serenity).toMatchObject({ label: "Serenity", workspaceIds: ["serenity-folder"] });
  expect(groups.slice(1).every((group) => !group.contextMenuActions?.length)).toBe(true);

  expect(deviceField.filterable).toBe(true);
  for (const workspace of workspaces.slice(1)) {
    const row = rows.find((row) => row.id === workspace.id);
    expect(deviceField.type.options.some((option) => option.value === workspace.device?.id)).toBe(true);
    expect(row).toMatchObject({
      attributes: { device: workspace.device?.id },
      resource: { device: workspace.device },
      target: { page: { id: "history" }, resource: { device: workspace.device } },
    });
  }
});

test("a device gets its own group when it rejoins the account, even while offline", async () => {
  const offline = { ...otherMac, id: "mac-past-a", online: false };
  const workspaces = [projectFolder, foreignFolder(offline.id), foreignFolder("mac-past-b")];
  const grouping = workspacesView.body.defaultSettings?.columnGrouping ?? "";
  const from = (rows: Awaited<ReturnType<typeof query>>["rows"], id: string) =>
    rows.find((row) => row.id === id)?.attributes[grouping];

  const before = await query([localDevice], workspaces);
  expect(from(before.rows, "mac-past-a-folder")).toBe(from(before.rows, "mac-past-b-folder"));

  const after = await query([localDevice, offline], workspaces);
  expect(from(after.rows, "mac-past-a-folder")).toBe(offline.id);
  expect(from(after.rows, "mac-past-b-folder")).toBe(from(before.rows, "mac-past-b-folder"));
});

test("device groups stay separate when the device list is unavailable", async () => {
  const workspaces = [projectFolder, ...olderMacs.map((id) => foreignFolder(id))];
  const { rows } = await query(undefined, workspaces);
  const grouping = workspacesView.body.defaultSettings?.columnGrouping ?? "";
  expect(rows.map((row) => row.attributes[grouping])).toEqual([localDevice.id, ...olderMacs]);
});

test("every workspace list can load its saved views from the declared Records kind", () => {
  const lists = extension.views?.filter((view) => view.body.kind === "resourceList") ?? [];
  expect(lists.map((view) => view.id)).toContain("workspaces");
  for (const { body } of lists) {
    if (body.kind !== "resourceList") throw new Error("Expected workspace list");
    expect(body.views?.kind).toBe("view");
    expect(extension.storage?.kinds.view).toBeDefined();
  }
});
