import { CloseButton, Dialog, Portal } from "@chakra-ui/react";
import type { Deadline } from "../contracts";
import { DeadlineForm } from "./deadline-form";
import { TrackForm } from "./track-form";
import type { PlanClient } from "./use-plan";

export type PlanCreation = { kind: "track" } | { kind: "deadline"; date?: string };

export type PlanEditor =
  | { kind: "track"; track?: { id: string; name: string } }
  | { kind: "deadline"; date?: string; deadline?: Deadline };

export function PlanCreationDialog(props: { editor: PlanEditor; client: PlanClient; onDone: () => void }) {
  const { editor, client, onDone } = props;
  const trackTitle = editor.kind === "track" && editor.track ? "Rename track" : "New feature track";
  const milestoneTitle = editor.kind === "deadline" && editor.deadline ? "Edit milestone" : "New milestone";
  return (
    <Dialog.Root open onOpenChange={({ open }) => !open && onDone()} size="md">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{editor.kind === "track" ? trackTitle : milestoneTitle}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body pb="md">
              {editor.kind === "track" ? (
                <TrackForm client={client} track={editor.track} onDone={onDone} />
              ) : (
                <DeadlineForm client={client} initialDate={editor.date} deadline={editor.deadline} onDone={onDone} />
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
