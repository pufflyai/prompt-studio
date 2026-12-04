// Mount one native dialog to create a ticket, agent gate, or milestone.
import type { GuestHost } from "@pstdio/sdk/extensions";
import type { Plan } from "../contracts";
import { type PlanEditor as MilestoneEditor, PlanCreationDialog } from "./plan-creation-dialog";
import { type CreateContext, TicketForm } from "./ticket-form";
import type { PlanClient } from "./use-plan";

export type Editor = MilestoneEditor | { kind: "ticket" | "gate"; context: CreateContext };

interface PlanEditorProps {
  editor: Editor;
  host: GuestHost;
  t: (key: string, fallback?: string) => string;
  client: PlanClient;
  plan: Plan;
  projectId: string;
  onDone: (ticketId?: string) => void;
}

export function PlanEditor(props: PlanEditorProps) {
  const { editor, host, t, client, plan, projectId, onDone } = props;
  if ("context" in editor) {
    return (
      <TicketForm
        host={host}
        t={t}
        client={client}
        plan={plan}
        projectId={projectId}
        context={editor.context}
        kind={editor.kind}
        onDone={onDone}
      />
    );
  }
  return <PlanCreationDialog editor={editor} client={client} onDone={onDone} />;
}
