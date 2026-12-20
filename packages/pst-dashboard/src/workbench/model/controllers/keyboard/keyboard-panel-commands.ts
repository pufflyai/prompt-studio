import { workbenchText } from "@/workbench/model/shared/localization";
import type { WorkbenchCore } from "../../workbench-core-types";
import { closeWorkbenchTab } from "../composition/reopen-tab";
import { registerKeyboardNewTab } from "./keyboard-new-tab";
import { registerKeyboardPanelNavigation } from "./keyboard-panel-navigation";
import { registerKeyboardPanelVisibility } from "./keyboard-panel-visibility";
import { presentationResourceKey, regionLabel, visibleKeyboardRegions } from "./keyboard-presentations";

export const registerKeyboardPanelCommands = (core: WorkbenchCore) => {
  registerKeyboardPanelNavigation(core);
  registerKeyboardPanelVisibility(core);
  registerKeyboardNewTab(core);
  const register = (name: string, labelKey: string, key: string, execute: () => void | Promise<void>) => {
    const id = `workbench.keyboard.${name}`;
    core.commands.registerCommand(
      {
        id,
        get label() {
          return workbenchText(labelKey);
        },
        category: "Panels and tabs",
      },
      { execute },
    );
    core.keybindings.registerKeybinding({
      id,
      action: { kind: "command", commandId: id },
      keybinding: `Alt+Shift+${key}`,
      allowInInputs: true,
    });
  };
  register("moveTab", "moveTab", "M", () => {
    const tabs = core.keyboard
      .visibleTargets()
      .filter((tab) => core.getPanelDestinations(tab.id).some((region) => region !== tab.region));
    core.keyboard.select(
      workbenchText("moveTab"),
      tabs.map((tab, index) => ({
        key: String(index + 1),
        label: `${tab.label} · ${regionLabel(tab.region)}`,
        choose: () => {
          core.keyboard.select(
            workbenchText("moveTabDestination"),
            core
              .getPanelDestinations(tab.id)
              .filter((region) => region !== tab.region)
              .map((region, index) => ({
                key: String(index + 1),
                label: regionLabel(region),
                choose: () => {
                  const current = core.keyboard.visibleTargets().find((current) => current.id === tab.id);
                  if (
                    !current ||
                    presentationResourceKey(current) !== presentationResourceKey(tab) ||
                    !core.getPanelDestinations(tab.id).includes(region)
                  ) {
                    core.keyboard.message(workbenchText("tabNoLongerAvailable"));
                    return;
                  }
                  core.movePanel(tab.id, region);
                  core.keyboard.close(false);
                },
              })),
          );
        },
      })),
    );
  });
  register("reposition", "repositionPanel", "P", () => {
    core.keyboard.select(
      workbenchText("repositionPanel"),
      visibleKeyboardRegions(core)
        .filter((region) => core.shell.getPanelPositions(region).length)
        .map((region, index) => ({
          key: String(index + 1),
          label: regionLabel(region),
          choose: () => {
            core.keyboard.select(
              workbenchText("panelPosition"),
              core.shell.getPanelPositions(region).map((position, index) => ({
                key: String(index + 1),
                label: workbenchText(position === "bottom" ? "bottomPosition" : position),
                choose: () => {
                  core.shell.repositionPanel(region, position);
                  core.keyboard.close(false);
                },
              })),
            );
          },
        })),
    );
  });
  register("focus", "focusPanel", "F", () => {
    const keepMode = core.keyboard.store.getState().active;
    core.keyboard.select(
      workbenchText("focusPanel"),
      core.keyboard.visibleTargets().map((tab, index) => ({
        key: String(index + 1),
        label: `${tab.label} · ${regionLabel(tab.region)}`,
        choose: () => {
          core.keyboard.selectPresentation(tab.id, tab.resource?.id);
          if (!keepMode) core.keyboard.finish();
        },
      })),
    );
  });
  register("closeTab", "closeTab", "X", () =>
    core.keyboard.select(
      workbenchText("closeTab"),
      core.keyboard
        .visibleTargets()
        .filter((tab) => core.composition.panelsFor(tab.region).closable.includes(tab.contributionId))
        .map((tab, index) => ({
          key: String(index + 1),
          label: `${tab.label} · ${regionLabel(tab.region)}`,
          choose: () => {
            if (
              core.keyboard
                .visibleTargets()
                .some(
                  (current) =>
                    current.id === tab.id && presentationResourceKey(current) === presentationResourceKey(tab),
                )
            ) {
              closeWorkbenchTab(core, tab.id, tab.placementIdentity);
            } else {
              core.keyboard.message(workbenchText("tabNoLongerAvailable"));
              return;
            }
            core.keyboard.close(false);
          },
        })),
    ),
  );
  register("pinTab", "pinOrUnpinTab", "I", () =>
    core.keyboard.select(
      workbenchText("pinOrUnpinTab"),
      core.keyboard
        .visibleTargets()
        .filter((tab) => tab.tabRetention)
        .map((tab, index) => ({
          key: String(index + 1),
          label: `${workbenchText(tab.tabRetention === "preview" ? "pinNamedTab" : "unpinNamedTab", { name: tab.label })} · ${regionLabel(tab.region)}`,
          choose: () => {
            const current = core.keyboard
              .visibleTargets()
              .find(
                (current) =>
                  current.id === tab.id &&
                  presentationResourceKey(current) === presentationResourceKey(tab) &&
                  current.tabRetention === tab.tabRetention,
              );
            if (!current) {
              core.keyboard.message(workbenchText("tabNoLongerAvailable"));
              return;
            }
            const pinned = tab.tabRetention === "preview";
            if (tab.placementIdentity) core.pinPlacement(tab.placementIdentity, pinned);
            else core.layout.updatePanel(tab.id, { strategy: { kind: pinned ? "persistent" : "preview" } });
            core.keyboard.close(false);
          },
        })),
    ),
  );
};
