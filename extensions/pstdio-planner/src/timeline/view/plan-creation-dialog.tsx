import { CloseButton, Dialog, Portal } from "@chakra-ui/react";
import type { Deadline } from "../contracts";
import { DeadlineForm } from "./deadline-form";
import type { PlanClient } from "./use-plan";

export type PlanEditor = { kind: "deadline"; date?: string; deadline?: Deadline };

export function PlanCreationDialog(props: { editor: PlanEditor; client: PlanClient; onDone: () => void }) {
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
