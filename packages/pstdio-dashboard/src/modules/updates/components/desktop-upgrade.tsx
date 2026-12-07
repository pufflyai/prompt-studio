import { Dialog, Portal } from "@chakra-ui/react";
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

  return (
    <Dialog.Root
      role="alertdialog"
      open={open}
      initialFocusEl={() => laterRef.current}
      closeOnInteractOutside={false}
      onOpenChange={({ open }) => onOpenChange(open)}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content
            onKeyDown={(event) => {
              if (event.key.toLowerCase() !== "y" || event.altKey || event.ctrlKey || event.metaKey || event.repeat)
                return;
              event.preventDefault();
              event.stopPropagation();
              onRestart();
            }}
          >
            <Dialog.Header>
              <Dialog.Title>Restart app to install upgrade?</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Dialog.Description role="status">Prompt Studio {version} is ready to install.</Dialog.Description>
            </Dialog.Body>
            <Dialog.Footer>
              <SdkButton ref={laterRef} data-size="sm" onClick={() => onOpenChange(false)}>
                Later
              </SdkButton>
              <SdkButton data-size="sm" data-variant="solid" aria-keyshortcuts="Y" onClick={onRestart}>
                Restart
              </SdkButton>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
