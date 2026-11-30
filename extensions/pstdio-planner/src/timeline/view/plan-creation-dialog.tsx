import { CloseButton, Dialog, Portal } from "@chakra-ui/react";
import { DeadlineForm } from "./deadline-form";
import { TrackForm } from "./track-form";
import type { PlanClient } from "./use-plan";

export type PlanCreation = { kind: "track" } | { kind: "deadline"; date?: string };

export function PlanCreationDialog(props: { editor: PlanCreation; client: PlanClient; onDone: () => void }) {
  const { editor, client, onDone } = props;
  return (
    <Dialog.Root open onOpenChange={({ open }) => !open && onDone()} size="md">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{editor.kind === "track" ? "New feature track" : "New milestone"}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body pb="md">
              {editor.kind === "track" ? (
                <TrackForm client={client} onDone={onDone} />
              ) : (
                <DeadlineForm client={client} initialDate={editor.date} onDone={onDone} />
              )}
            </Dialog.Body>
            <Dialog.CloseTrigger asChild>
              <CloseButton aria-label="Close" size="sm" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
