import { CloseButton } from "@chakra-ui/react";
import { ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import type { ReactNode } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";

interface TeamDialogProps {
  title: string;
  children: ReactNode;
  close: () => void;
  action?: string;
  disabled?: boolean;
  submit?: () => void;
}
export const TeamDialog = ({ title, children, close, action, disabled, submit }: TeamDialogProps) => {
  const { t } = useCloudContext();
  return (
    <Dialog.Root open onOpenChange={({ open }) => !open && close()} size="sm" placement="center">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" />
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body>{children}</Dialog.Body>
            <Dialog.Footer>
              <Button size="sm" variant="ghost" onClick={close}>
                {submit ? t("actions.cancel", "Cancel") : t("members.done", "Done")}
              </Button>
              {submit && (
                <Button size="sm" variant="primary" disabled={disabled} onClick={submit}>
                  {action}
                </Button>
              )}
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
