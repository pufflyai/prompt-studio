import type { WorkbenchCore } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchCommandPalette } from "./command-palette";
import type { CommandParamFieldRenderer } from "./command-params-dialog";

interface WorkbenchCommandPaletteHostProps {
  workbench: WorkbenchCore;
  renderParamField?: CommandParamFieldRenderer;
}

export const WorkbenchCommandPaletteHost = ({ workbench, renderParamField }: WorkbenchCommandPaletteHostProps) => {
  const { open, initialQuery } = useWorkbenchStore(workbench.commandPalette.store, (state) => state);
  return (
    <WorkbenchCommandPalette
      workbench={workbench}
      open={open}
      initialQuery={initialQuery}
      renderParamField={renderParamField}
      onClose={() => workbench.commandPalette.close()}
    />
  );
};
