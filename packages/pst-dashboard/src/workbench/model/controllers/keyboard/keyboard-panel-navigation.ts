import { workbenchText } from "@/workbench/model/shared/localization";
import { resolveArrangement } from "../../registries/layout/panel-positions";
import { activeWorkbenchPlacement } from "../../workbench-core-connections";
import type { WorkbenchCore } from "../../workbench-core-types";
import type { KeyboardPresentation } from "./keyboard-presentations";

export const registerKeyboardPanelNavigation = (core: WorkbenchCore) => {
  const destination = (direction: string) => {
    const state = core.keyboard.store.getState();
    let targets: KeyboardPresentation[] | undefined;
    const visibleTargets = () => (targets ??= core.keyboard.visibleTargets());
    const current = state.active
      ? (state.selectedRegion ?? "main")
      : (core.focus.getActiveRegion() ??
        visibleTargets().find((target) => target.id === activeWorkbenchPlacement(core)?.widgetId)?.region ??
        "main");
    const arrangement = resolveArrangement(core.layout.getLayout().arrangement);
    const transitions: Record<string, Record<string, string>> = {
      main: { [arrangement.side]: "side", [arrangement.secondary === "top" ? "up" : "down"]: "secondary" },
      secondary: { [arrangement.side]: "side", [arrangement.secondary === "top" ? "down" : "up"]: "main" },
      side: { [arrangement.side === "left" ? "right" : "left"]: "main" },
    };
    const region = transitions[current]?.[direction];
    if (!region) return;
    return visibleTargets().find((target) => target.region === region);
  };
  for (const [direction, keybinding, labelKey] of [
    ["left", "H", "focusPanelLeft"],
    ["right", "L", "focusPanelRight"],
    ["up", "U", "focusPanelUp"],
    ["down", "D", "focusPanelDown"],
  ] as const) {
    const commandId = `workbench.keyboard.focus.${direction}`;
    core.commands.registerCommand(
      {
        id: commandId,
        get label() {
          return workbenchText(labelKey);
        },
        category: "Panels and tabs",
      },
      {
        isEnabled: () => Boolean(destination(direction)),
        execute: () => {
          const target = destination(direction);
          if (target) core.keyboard.selectPresentation(target.id, target.resource?.id);
        },
      },
    );
    core.keybindings.registerKeybinding({
      action: { kind: "command", commandId },
      keybinding: `Alt+Shift+${keybinding}`,
      allowInInputs: true,
    });
  }
};
