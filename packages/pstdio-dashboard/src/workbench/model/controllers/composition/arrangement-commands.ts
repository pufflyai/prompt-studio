import { workbenchText } from "@/workbench/model/shared/localization";
import type { WorkbenchPanelRegion, WorkbenchTabPosition } from "../../registries/layout/layout-types";
import type { WorkbenchCore } from "../../workbench-core-types";
import { getPageContentRecovery } from "../page-runtime/page-content-recovery";
import { registerPanelCommands } from "../shell/panel-commands";
import { registerPositionCommands } from "../shell/position-commands";
import { registerReopenTab } from "./reopen-tab";

export const registerArrangementCommands = (core: WorkbenchCore) => {
  registerPanelCommands(core);
  registerReopenTab(core);
  registerPositionCommands(core);
  core.commands.registerCommand(
    {
      id: "workbench.reopenPageContent",
      get label() {
        return workbenchText("restoreMain");
      },
      category: "Workbench",
    },
    { execute: () => getPageContentRecovery(core)?.open?.() },
  );
  core.commands.registerCommand(
    {
      id: "workbench.resetLayout",
      get label() {
        return workbenchText("resetWorkbenchLayout");
      },
      category: "Workbench",
      icon: "RotateCcw",
    },
    { execute: () => core.resetLayout() },
  );
  core.commands.registerCommand<{ instanceId: string; region: WorkbenchPanelRegion; position?: WorkbenchTabPosition }>(
    {
      id: "workbench.movePanel",
      get label() {
        return workbenchText("moveWorkbenchTab");
      },
      category: "Workbench",
      icon: "PanelsTopLeft",
      params: {
        instanceId: {
          type: "string",
          get label() {
            return workbenchText("tabInstance");
          },
          required: true,
        },
        region: {
          type: "string",
          get label() {
            return workbenchText("destination");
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
                return workbenchText("secondary");
              },
              value: "secondary",
            },
          ],
        },
      },
    },
    { execute: (args) => core.movePanel(args.instanceId, args.region, args.position) },
  );
};
