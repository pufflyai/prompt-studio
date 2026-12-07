import { SettingsMenu, type SettingsMenuProps } from "../settings/settings-menu";
import { WorkbenchDialog } from "./dialog";

export const WorkbenchSettingsDialog = ({
  open,
  onOpenChange,
  title = "Settings",
  groups,
}: Pick<SettingsMenuProps, "title" | "groups"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <WorkbenchDialog
    open={open}
    onOpenChange={onOpenChange}
    title={title}
    closeLabel="Close settings"
    contentLabel="Settings options"
    className="pstdio-settings-dialog"
  >
    <SettingsMenu groups={groups} />
  </WorkbenchDialog>
);
