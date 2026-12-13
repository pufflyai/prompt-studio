import { workbenchText } from "@/workbench/model/shared/localization";
import type { WorkbenchPanelRegion } from "../../registries/layout/layout-types";
import type { WorkbenchCore } from "../../workbench-core-types";
import type { WorkbenchShellOpenRegion } from "./shell-controller";

export const registerPanelCommands = (core: WorkbenchCore) => {
  core.commands.registerCommand<{ region: WorkbenchShellOpenRegion; size: number }>(
    {
      id: "workbench.resizePanel",
      get label() {
        return workbenchText("resizePanel");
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
                return workbenchText("navigation");
              },
              value: "sidenav",
            },
            {
              get label() {
                return workbenchText("bottom");
              },
              value: "secondary",
            },
            {
              get label() {
                return workbenchText("side");
              },
              value: "side",
            },
          ],
        },
        size: {
          type: "number",
          get label() {
            return workbenchText("sizePixels");
          },
          required: true,
        },
      },
    },
    { execute: ({ region, size }) => core.shell.setRegionSize(region, size) },
  );
  core.commands.registerCommand<{ presentation: "attached" | "floating" | "closed" }>(
    {
      id: "workbench.setSidePanelPresentation",
      get label() {
        return workbenchText("setSidePresentation");
      },
      category: "Workbench",
      params: {
        presentation: {
          type: "string",
          get label() {
            return workbenchText("presentation");
          },
          required: true,
          options: [
            {
              get label() {
                return workbenchText("attached");
              },
              value: "attached",
            },
            {
              get label() {
                return workbenchText("floating");
              },
              value: "floating",
            },
            {
              get label() {
                return workbenchText("closed");
              },
              value: "closed",
            },
          ],
        },
      },
    },
    { execute: ({ presentation }) => core.shell.setSidePanelPresentation(presentation) },
  );
  core.commands.registerCommand<{ region: WorkbenchShellOpenRegion; open: boolean }>(
    {
      id: "workbench.setPanelOpen",
      get label() {
        return workbenchText("showOrHidePanel");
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
                return workbenchText("navigation");
              },
              value: "sidenav",
            },
            {
              get label() {
                return workbenchText("bottom");
              },
              value: "secondary",
            },
            {
              get label() {
                return workbenchText("side");
              },
              value: "side",
            },
          ],
        },
        open: {
          type: "boolean",
          get label() {
            return workbenchText("panelOpen");
          },
          required: true,
        },
      },
    },
    { execute: ({ region, open }) => core.shell.setRegionOpen(region, open) },
  );
  core.commands.registerCommand<{ region: WorkbenchPanelRegion; visible: boolean }>(
    {
      id: "workbench.setPanelHeaderVisible",
      get label() {
        return workbenchText("showOrHideHeader");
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
                return workbenchText("bottom");
              },
              value: "secondary",
            },
            {
              get label() {
                return workbenchText("side");
              },
              value: "side",
            },
          ],
        },
        visible: {
          type: "boolean",
          get label() {
            return workbenchText("headerVisible");
          },
          required: true,
        },
      },
    },
    { execute: ({ region, visible }) => core.shell.setHeaderVisible(region, visible) },
  );
};
