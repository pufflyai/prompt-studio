import { workbenchText } from "@/workbench/model/shared/localization";
import type { WorkbenchPanelPosition, WorkbenchPositionedRegion } from "../../registries/layout/panel-positions";
import type { WorkbenchCore } from "../../workbench-core-types";
import { registerMenuHeaderCommands } from "../panel-menus/menu-header-settings";

export const registerPositionCommands = (core: WorkbenchCore) => {
  registerMenuHeaderCommands(core);
  const position = {
    type: "string" as const,
    get label() {
      return workbenchText("position");
    },
    required: true,
    get options() {
      return (["left", "right", "top", "bottom"] as const).map((value) => ({
        label: workbenchText(value === "bottom" ? "bottomPosition" : value),
        value,
      }));
    },
  };
  core.commands.registerCommand<{ region: WorkbenchPositionedRegion; position: WorkbenchPanelPosition }>(
    {
      id: "workbench.repositionPanel",
      get label() {
        return workbenchText("changePanelPosition");
      },
      category: "Workbench",
      params: {
        region: {
          type: "string",
          get label() {
            return workbenchText("panel");
          },
          required: true,
          options: [
            {
              get label() {
                return workbenchText("main");
              },
              value: "main",
            },
            {
              get label() {
                return workbenchText("side");
              },
              value: "side",
            },
            {
              get label() {
                return workbenchText("bottom");
              },
              value: "secondary",
            },
            {
              get label() {
                return workbenchText("navigation");
              },
              value: "sidenav",
            },
          ],
        },
        position,
      },
    },
    { execute: (args) => core.shell.repositionPanel(args.region, args.position) },
  );
  core.commands.registerCommand<{ position: WorkbenchPanelPosition }>(
    {
      id: "workbench.setActionBarPosition",
      get label() {
        return workbenchText("changeActionBarPosition");
      },
      category: "Workbench",
      params: { position },
    },
    { execute: (args) => core.shell.repositionPanel("activity", args.position) },
  );
};
