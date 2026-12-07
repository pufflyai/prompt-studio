import { useUiPortalContainer } from "@pstdio/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useRef } from "react";
import { WorkbenchIcon } from "../../../workbench/shell/shared/icon";

interface UpgradeConfirmationProps {
  version: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestart: () => void;
}

export const DesktopUpgradeButton = ({ onClick }: { onClick: () => void }) => (
  <SdkButton data-size="xs" data-variant="ghost" onClick={onClick}>
    <WorkbenchIcon name="arrow-down-to-line" size={14} />
    Update available
  </SdkButton>
);

export const DesktopUpgradeDialog = (props: UpgradeConfirmationProps) => {
  const { version, open, onOpenChange, onRestart } = props;
  const laterRef = useRef<HTMLButtonElement>(null);

  const container = useUiPortalContainer();
  return (
    <AlertDialog container={container} open={open} onOpenChange={onOpenChange}>
      <AlertDialogBackdrop />

      <AlertDialogContent
        initialFocus={() => laterRef.current}
        onKeyDown={(event) => {
          if (event.key.toLowerCase() !== "y" || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
          event.preventDefault();
          event.stopPropagation();
          onRestart();
        }}
      >
        <header className="dashboard-dialog-header">
          <AlertDialogTitle>Restart app to install upgrade?</AlertDialogTitle>
        </header>
        <div className="dashboard-dialog-body">
          <AlertDialogDescription role="status">Prompt Studio {version} is ready to install.</AlertDialogDescription>
        </div>
        <footer className="dashboard-dialog-footer">
          <SdkButton ref={laterRef} data-size="sm" onClick={() => onOpenChange(false)}>
            Later
          </SdkButton>
          <SdkButton data-size="sm" data-variant="solid" aria-keyshortcuts="Y" onClick={onRestart}>
            Restart
          </SdkButton>
        </footer>
      </AlertDialogContent>
    </AlertDialog>
  );
};
