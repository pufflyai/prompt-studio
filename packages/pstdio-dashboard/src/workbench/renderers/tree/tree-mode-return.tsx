import { ListRow } from "@pstdio/ui";
import type { WorkbenchCore } from "../../model";
import {
  MODE_RETURN_COMMAND_ID,
  modeReturnLabel,
} from "../../model/controllers/page-location/mode-navigation-shortcuts";
import { runUserAction } from "../../model/shared/run-user-action";
import { useNavigationDepth } from "../../navigation/use-navigation-depth";
import { WorkbenchShortcutHint } from "../../shell/keybindings/shortcut-hint";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";

export const TreeModeReturn = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const depth = useNavigationDepth(workbench);
  const mode = useWorkbenchStore(workbench.modes.store, (state) =>
    state.activeModeId ? state.modes[state.activeModeId] : undefined,
  );
  if (!depth || !mode) return null;
  const label = modeReturnLabel(workbench);

  return (
    <fieldset aria-label="Return navigation" className="workbench-navigation-return">
      <ListRow
        id="workbench.navigation.root"
        role="button"
        label={label}
        icon={<WorkbenchIcon name="ArrowLeft" size={14} />}
        variant="compact"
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
    </fieldset>
  );
};
