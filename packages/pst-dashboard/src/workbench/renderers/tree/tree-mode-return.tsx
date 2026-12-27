import { useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../../model";
import {
  MODE_RETURN_COMMAND_ID,
  modeReturnLabel,
} from "../../model/controllers/page-location/mode-navigation-shortcuts";
import { resolveNavigationLevels } from "../../model/controllers/page-location/navigation-level";
import { runUserAction } from "../../model/shared/run-user-action";
import { WorkbenchShortcutHint } from "../../shell/keybindings/shortcut-hint";
import { NavigationReturnRow } from "../../shell/shared/navigation-return-row";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";

export const TreeModeReturn = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const pages = useWorkbenchStore(workbench.pages.store, (state) => state);
  const mode = useWorkbenchStore(workbench.modes.store, (state) =>
    state.activeModeId ? state.modes[state.activeModeId] : undefined,
  );
  const hasLevel = useSyncExternalStore(
    (listener) => {
      const subscription = workbench.navigationTrees.onDidChange(listener);
      return () => subscription.dispose();
    },
    () =>
      resolveNavigationLevels({
        location: pages.location,
        navigationLocation: pages.navigationLocation,
        pages: Object.values(pages.pages),
        navigationTrees: workbench.navigationTrees,
      }).length > 0,
  );
  if (!hasLevel || !mode) return null;
  const label = modeReturnLabel(workbench);

  return (
    <NavigationReturnRow
      id="workbench.navigation.root"
      label={label}
      endContent={
        <WorkbenchShortcutHint
          workbench={workbench}
          action={{ kind: "command", commandId: MODE_RETURN_COMMAND_ID }}
          modeOnly
        />
      }
      onActivate={() => {
        void runUserAction(workbench, label, () => workbench.commands.executeCommand(MODE_RETURN_COMMAND_ID));
      }}
    />
  );
};
