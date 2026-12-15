import type { Menu, MenuItemConstructorOptions } from "electron";

export const setApplicationCommandsEnabled = (menu: Menu | null, enabled: boolean) => {
  for (const item of menu?.items ?? []) {
    if (item.id?.startsWith("workbench.") || item.id?.startsWith("dashboard.")) item.enabled = enabled;
    if (item.submenu) setApplicationCommandsEnabled(item.submenu, enabled);
  }
};

export const createApplicationMenuTemplate = (
  platform: NodeJS.Platform,
  checkForUpdates: () => void,
  executeCommand: (commandId: string) => void,
  installCli?: () => void,
  exportDiagnostics?: () => void,
) => {
  const command = (id: string, label: string, accelerator?: string) =>
    ({
      id,
      label,
      accelerator,
      enabled: false,
      click: () => executeCommand(id),
    }) satisfies MenuItemConstructorOptions;
  const standardMenus: MenuItemConstructorOptions[] = [
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" },
        { type: "separator" },
        ...(platform === "darwin" ? [] : [command("workbench.settings.open", "Settings…", "CmdOrCtrl+,")]),
        command("dashboard.openShortcuts", "Keyboard Shortcuts"),
      ],
    },
    {
      label: "View",
      submenu: [
        command("dashboard.openCommandPalette", "Search…"),
        command("dashboard.openProjects", "Open Project…"),
        command("workbench.toggleSideBar", "Toggle Sidebar"),
        command("dashboard.openNotifications", "Notifications"),
        { type: "separator" },
        command("workbench.action.navigateBack", "Back"),
        command("workbench.action.navigateForward", "Forward"),
        { type: "separator" },
        command("workbench.action.changeTheme", "Change Theme…"),
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  const updateItem: MenuItemConstructorOptions = {
    label: "Check for Updates…",
    click: checkForUpdates,
  };

  const diagnostics: MenuItemConstructorOptions[] = exportDiagnostics
    ? [{ label: "Export diagnostics…", click: exportDiagnostics }]
    : [];
  if (platform === "darwin") {
    return [
      {
        label: "Prompt Studio",
        submenu: [
          { role: "about" },
          { type: "separator" },
          command("workbench.settings.open", "Settings…", "CmdOrCtrl+,"),
          updateItem,
          ...(installCli ? [{ label: "Install pst Command…", click: installCli }] : []),
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      ...standardMenus,
      { label: "Help", submenu: diagnostics },
    ] satisfies MenuItemConstructorOptions[];
  }

  return [
    ...standardMenus,
    {
      label: "Help",
      submenu: [...diagnostics, updateItem, { type: "separator" }, { role: "about" }],
    },
  ] satisfies MenuItemConstructorOptions[];
};
