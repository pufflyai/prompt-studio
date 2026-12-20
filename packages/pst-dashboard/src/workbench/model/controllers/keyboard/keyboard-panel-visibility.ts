import { workbenchText } from "@/workbench/model/shared/localization";
import { workbenchCommandPaletteMenuPath } from "../../registries/menus/workbench-menu-paths";
import type { WorkbenchCore } from "../../workbench-core-types";

export const registerKeyboardPanelVisibility = (core: WorkbenchCore) => {
  for (const [region, key, label] of [
    ["sidenav", "S", "toggleSidenav"],
    ["secondary", "B", "toggleSecondaryPanel"],
    ["side", "E", "toggleSidePanel"],
  ] as const) {
    const id = region === "sidenav" ? "workbench.toggleSideBar" : `workbench.keyboard.toggle.${region}`;
    core.commands.registerCommand(
      {
        id,
        get label() {
          return workbenchText(label);
        },
        category: "Layout",
        icon: { sidenav: "PanelLeft", secondary: "PanelBottom", side: "PanelRight" }[region],
      },
      {
        isEnabled: () => {
          const policy = core.shell.getPanelPolicy(region);
          return policy.open ? policy.canClose : policy.canOpen;
        },
        execute: () => core.shell.setRegionOpen(region, !core.shell.getRegionState(region).open),
      },
    );
    core.keybindings.registerKeybinding({
      id: region === "sidenav" ? undefined : id,
      action: { kind: "command", commandId: id },
      keybinding: `Alt+Shift+${key}`,
      allowInInputs: true,
    });
    core.layout.registerMenuItem(workbenchCommandPaletteMenuPath, { commandId: id });
  }
};
