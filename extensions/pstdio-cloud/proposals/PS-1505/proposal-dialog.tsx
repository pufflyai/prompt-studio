import { CloseButton } from "@chakra-ui/react";
import { ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import type { ReactNode } from "react";
import { Button } from "../../src/button";

interface ProposalDialogProps {
  title: string;
  children: ReactNode;
  close: () => void;
  action?: string;
  disabled?: boolean;
  submit?: () => void;
}
export const ProposalDialog = ({ title, children, close, action, disabled, submit }: ProposalDialogProps) => (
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
              {submit ? "Cancel" : "Done"}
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
