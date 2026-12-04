// Own ticket selection, review navigation, editing, and canvas actions independently of the panel header.
import type { GuestHost, NavigationTarget } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { isSingleSelectTicketTag } from "../../data/ticket-tags";
import type { Plan } from "../contracts";
import type { BackgroundContext } from "./background-menu";
import type { DropTarget } from "./drag";
import type { Editor } from "./plan-editor";
import { relationsFor, useDragAndDrop, type useViewSections } from "./plan-state";
import type { PlanViewProps } from "./plan-view";
import type { PlanClient } from "./use-plan";
import { planEvents } from "./use-plan";
import { usePlannerQuery } from "./use-planner-query";

export function usePlanActions({
  host,
  client,
  plan,
  sections,
  tracks,
  toggle,
  moveTicket,
  onReview,
}: {
  host: GuestHost;
  client: PlanClient;
  plan: Plan | undefined;
  moveTicket: (ticketId: string, target: DropTarget) => void;
} & Pick<ReturnType<typeof useViewSections>, "sections" | "toggle"> &
  Pick<PlanViewProps, "tracks" | "onReview">) {
  // Ordinary previews highlight the graph without also opening inline details.
  const [selection, setSelection] = useState<{ id: string; presentation: "preview" | "details" }>();
  const selectedId = selection?.id;
  const setSelectedId = (id?: string) => setSelection(id ? { id, presentation: "details" } : undefined);
  const [editor, setEditor] = useState<Editor>();
  const [context, setContext] = useState<BackgroundContext>();
  const dnd = useDragAndDrop(moveTicket);
  const resident = plan?.sections.flatMap(({ rows }) => rows).find(({ id }) => id === selectedId);
  const {
    value: outsidePlan,
    error: selectionError,
    retry: retrySelection,
  } = usePlannerQuery(
    client,
    client.commands["timeline.plan.read"].query({ ticketId: selectedId ?? "" }, { events: planEvents }),
    Boolean(selectedId && !resident),
  );
  const outside = outsidePlan?.sections.flatMap(({ rows }) => rows).find(({ id }) => id === selectedId);
  const selected = resident ?? (outside?.id === selectedId ? outside : undefined);
  const relations = relationsFor(selected, plan);
  const open = (target: NavigationTarget) => void host.call("navigation.open", { target });
  const viewProps: Omit<PlanViewProps, "today"> = {
    sections,
    tracks,
    relations,
    selectedId,
    dragId: dnd.dragId,
    dropTarget: dnd.dropTarget,
    onSelect: (id) => setSelection({ id, presentation: "preview" }),
    onDragStart: dnd.setDragId,
    onDragTarget: (target) => {
      const grouping = plan?.trackProperty;
      const source = plan?.sections.flatMap(({ rows }) => rows).find(({ id }) => id === dnd.dragId);
      if (grouping && !isSingleSelectTicketTag(grouping) && source && target.trackId !== source.trackId) {
        dnd.setDropTarget({ deadlineId: target.deadlineId, trackId: source.trackId });
      } else dnd.setDropTarget(target);
    },
    onDrop: dnd.drop,
    onToggle: toggle,
    onRenameDeadline: (deadline, name) =>
      client.commands["timeline.deadline.update"]({ deadline, name, literalName: true }),
    onRedate: (deadline, date) => client.commands["timeline.deadline.update"]({ deadline, date }),
    onReview,
    onDelete: (deadline) => {
      // Command failures are already reported by host chrome.
      void client.commands["timeline.deadline.delete"]({ deadline }).catch(() => {});
    },
    onContext: setContext,
    onCreateDeadline: (date) => setEditor({ kind: "deadline", date }),
  };
  const done = (ticketId?: string) => {
    setEditor(undefined);
    if (ticketId) {
      setSelectedId(ticketId);
    }
  };
  return {
    selectionError: selectedId && !resident ? selectionError : undefined,
    retrySelection,
    viewProps,
    selected: selected?.gate || selection?.presentation === "details" ? selected : undefined,
    open,
    editor,
    context,
    setSelectedId,
    setContext,
    setEditor,
    done,
  };
}
