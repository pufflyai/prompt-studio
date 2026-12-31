import { ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import type { ReactNode } from "react";

interface Props {
  title: string;
  busy: boolean;
  close(): void;
  onEscapeKeyDown?(event: KeyboardEvent): void;
  children: ReactNode;
  footer: ReactNode;
}

export function MemoryDialog({ title, busy, close, onEscapeKeyDown, children, footer }: Props) {
  return (
    <Dialog.Root
      open
      placement="center"
      scrollBehavior="inside"
      closeOnInteractOutside={false}
      closeOnEscape={!busy}
      onEscapeKeyDown={onEscapeKeyDown}
      onOpenChange={({ open }) => {
        if (!open && !busy) close();
      }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner padding="sm">
          <Dialog.Content maxW="lg" maxH="calc(100dvh - 2rem)">
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>{children}</Dialog.Body>
            <Dialog.Footer flexWrap="wrap">{footer}</Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
