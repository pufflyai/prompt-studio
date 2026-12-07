import { Box } from "@chakra-ui/react";
import { createWorkbench } from "@pstdio/workbench";
import {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
  Workbench,
  WorkbenchThemeProvider,
} from "@pstdio/workbench/react";
import { useState } from "react";
import { KeyboardShortcutsSettingsPanel } from "./keyboard-shortcuts-settings-panel";

export default { title: "UI V1/Product/Settings/Keyboard shortcuts", fullscreen: true };
export const EditShortcut = () => {
  const [workbench] = useState(() => {
    const core = createWorkbench();
    core.registerModule(createWorkbenchSettingsModule());
    core.views.registerView({
      id: "preview.shortcuts",
      title: "Keyboard shortcuts",
      body: { kind: "react", render: () => <KeyboardShortcutsSettingsPanel workbench={core} /> },
    });
    core.settings.registerPanel({
      id: "keyboard-shortcuts",
      title: "Keyboard shortcuts",
      kind: "view",
      scope: "global",
      viewId: "preview.shortcuts",
    });
    void core.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "keyboard-shortcuts" });
    return core;
  });
  return (
    <WorkbenchThemeProvider>
      <Box h="100dvh">
        <Workbench workbench={workbench} />
      </Box>
    </WorkbenchThemeProvider>
  );
};
