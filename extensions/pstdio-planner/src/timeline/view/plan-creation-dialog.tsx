import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import type { Deadline } from "../contracts";
import { DeadlineForm } from "./deadline-form";
import type { PlanClient } from "./use-plan";
import "./planner-timeline.css";

export type PlanEditor = { kind: "deadline"; date?: string; deadline?: Deadline };

export function PlanCreationDialog(props: { editor: PlanEditor; client: PlanClient; onDone: () => void }) {
  const { editor, client, onDone } = props;
  const title = editor.deadline ? "Edit milestone" : "New milestone";
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogBackdrop />
      <DialogContent className="planner-timeline-dialog">
        <header className="planner-timeline-dialog-header">
          <DialogTitle>{title}</DialogTitle>
          <DialogClose aria-label="Close" render={<Button data-size="sm" data-variant="ghost" />}>
            <X aria-hidden="true" />
          </DialogClose>
        </header>
        <DeadlineForm client={client} initialDate={editor.date} deadline={editor.deadline} onDone={onDone} />
      </DialogContent>
    </Dialog>
  );
}
