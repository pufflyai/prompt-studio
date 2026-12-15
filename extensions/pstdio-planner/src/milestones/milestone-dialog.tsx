import { CloseButton, Dialog, Portal } from "@chakra-ui/react";
import type { MilestoneClient } from "./client";
import type { Deadline } from "./contracts";
import { DeadlineForm } from "./deadline-form";

export type MilestoneEditor = { date?: string; deadline?: Deadline };

export function MilestoneDialog(props: { editor: MilestoneEditor; client: MilestoneClient; onDone: () => void }) {
  const { editor, client, onDone } = props;
  const title = editor.deadline ? "Edit milestone" : "New milestone";
  return (
    <Dialog.Root open onOpenChange={({ open }) => !open && onDone()} size="md">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            <DeadlineForm client={client} initialDate={editor.date} deadline={editor.deadline} onDone={onDone} />
            <Dialog.CloseTrigger asChild>
              <CloseButton aria-label="Close" size="sm" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
