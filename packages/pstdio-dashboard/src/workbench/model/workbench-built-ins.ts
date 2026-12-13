import { workbenchText } from "@/workbench/model/shared/localization";
import type { KeybindingSequence } from "./registries/keybindings/keybinding-registry";
import { workbenchCommandPaletteMenuPath } from "./registries/menus/workbench-menu-paths";
import type { WorkbenchCore } from "./workbench-core";

interface BuiltinCommand {
  id: string;
  labelKey: string;
  icon: string;
  keybinding?: KeybindingSequence;
  category?: string;
  allowInInputs?: boolean;
  when?: string;
  execute: (workbench: WorkbenchCore) => void;
}

export const workbenchSingleTabContextKey = "workbench.singleTab";
export const workbenchRecoveryAvailableContextKey = "workbench.recoveryAvailable";
const commandPaletteWhen = `!${workbenchSingleTabContextKey}`;

// Defaults use `Mod` so a single chord works on macOS (Cmd), Windows, and
// Linux (Ctrl). The command palette intentionally claims the browser print
// chord. Other built-ins must avoid the reserved table in `pstdio-extensions`.
const builtinCommands: BuiltinCommand[] = [
  {
    id: "workbench.toggleCommandPalette",
    labelKey: "searchCommandsAndResources",
    icon: "Command",
    keybinding: "Mod+P",
    when: commandPaletteWhen,
    allowInInputs: true,
    execute: (workbench: WorkbenchCore) => workbench.commandPalette.toggle(),
  },
  {
    id: "workbench.action.showCommands",
    labelKey: "runCommand",
    icon: "Terminal",
    keybinding: "Alt+Shift+K",
    when: `${commandPaletteWhen} || ${workbenchRecoveryAvailableContextKey}`,
    allowInInputs: true,
    execute: (workbench: WorkbenchCore) => workbench.commandPalette.open({ initialQuery: "> " }),
  },
  {
    id: "workbench.action.changeTheme",
    labelKey: "chooseColorTheme",
    category: "Appearance",
    icon: "Palette",
    keybinding: "Alt+Shift+T",
    when: commandPaletteWhen,
    execute: (workbench: WorkbenchCore) => workbench.commandPalette.open({ view: "theme" }),
  },
  {
    id: "workbench.action.navigateBack",
    labelKey: "goBack",
    icon: "ArrowLeft",
    keybinding: "Alt+Shift+ArrowLeft",
    category: "Navigation",
    execute: (workbench: WorkbenchCore) => {
      workbench.pageLocations.goBack();
    },
  },
  {
    id: "workbench.action.navigateForward",
    labelKey: "goForward",
    icon: "ArrowRight",
    keybinding: "Alt+Shift+ArrowRight",
    category: "Navigation",
    execute: (workbench: WorkbenchCore) => {
      workbench.pageLocations.goForward();
    },
  },
];

export const registerWorkbenchBuiltIns = (workbench: WorkbenchCore) => {
  for (const command of builtinCommands) {
    const when = [command.when, command.allowInInputs ? undefined : "!inputFocus"].filter(Boolean).join(" && ");
    workbench.commands.registerCommand(
      {
        id: command.id,
        get label() {
          return workbenchText(command.labelKey);
        },
        category: command.category ?? "Workbench",
        icon: command.icon,
        when: when || undefined,
      },
      { execute: () => command.execute(workbench) },
    );
    if (command.keybinding)
      workbench.keybindings.registerKeybinding({
        action: { kind: "command", commandId: command.id },
        keybinding: command.keybinding,
        when: when || undefined,
        allowInInputs: command.allowInInputs,
      });
    workbench.layout.registerMenuItem(workbenchCommandPaletteMenuPath, {
      commandId: command.id,
      group: command.category ?? "Workbench",
    });
  }
  registerModeNavigationShortcuts(workbench);
};

import { registerModeNavigationShortcuts } from "./controllers/page-location/mode-navigation-shortcuts";
