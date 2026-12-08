import type { WebviewCommandQuery } from "@pstdio/sdk/extensions";
import { useEffect, useRef, useState } from "react";
import { ticketTagAttributeId } from "../../data/mappers";
import { isSingleSelectTicketTag } from "../../data/ticket-tags";
import type { DropTarget } from "./drag";
import { previewTimelineMove, type TimelineWindow } from "./timeline-move-preview";
import type { PlanClient } from "./use-plan";

interface PendingMove {
  id: symbol;
  query: WebviewCommandQuery<TimelineWindow>;
  base: TimelineWindow;
  ticketId: string;
  target: DropTarget;
  rejected?: true;
  recovery?: ReturnType<PendingMove["query"]["getSnapshot"]>;
}

export function useTimelineMoves(
  client: PlanClient,
  query: PendingMove["query"],
  confirmed: TimelineWindow | undefined,
) {
  const [pending, setPending] = useState<PendingMove[]>([]);
  const writes = useRef(Promise.resolve());
  const moveTicket = (ticketId: string, drop: DropTarget) => {
    if (!confirmed) return;
    const tag = confirmed.trackProperty;
    const target = tag && isSingleSelectTicketTag(tag) ? drop : { ...drop, trackId: undefined };
    const id = Symbol();
    setPending((current) => [
      ...current,
      { id, query, base: current.find((item) => item.query === query)?.base ?? confirmed, ticketId, target },
    ]);
    const settle = () =>
      setPending((current) =>
        current.findLast((item) => item.query === query)?.id === id
          ? current.filter((item) => item.query !== query)
          : current,
      );
    // Keep command order for rapid drops while each card responds immediately.
    writes.current = writes.current.then(async () => {
      try {
        if (tag && target.trackId !== undefined) {
          await client.commands["set-ticket-attribute"]({
            rowId: ticketId,
            attributeId: ticketTagAttributeId(tag),
            value: target.trackId ?? "",
            expectedTagType: "single_select",
          });
        }
        await client.commands["timeline.plan.move"]({
          ticket: ticketId,
          deadline: target.deadlineId ?? "none",
          before: target.beforeId,
        });
      } catch {
        // The bridge shows the action error. Re-read in case the tag change already saved.
        setPending((current) => current.map((item) => (item.id === id ? { ...item, rejected: true } : item)));
      }
      if (query.isDisposed()) {
        settle();
        return;
      }
      // Reconcile independently. Only the last write can replace the whole preview with saved data.
      const observed = query.getSnapshot();
      void query.refresh().then(settle, () => {
        // The write may have succeeded. Keep its preview until a subsequent read confirms it.
        setPending((current) => {
          const local = current.filter((item) => item.query === query);
          if (local.at(-1)?.id !== id) return current;
          return local.every((item) => item.rejected)
            ? current.filter((item) => item.query !== query)
            : current.map((item) => (item.id === id ? { ...item, recovery: observed } : item));
        });
      });
    });
  };
  const local = pending.filter((move) => move.query === query);
  const recovery = local.at(-1);
  const observed = query.getSnapshot();
  useEffect(() => {
    if (!recovery?.recovery || observed === recovery.recovery || !observed.data || observed.fetching || observed.error)
      return;
    setPending((current) =>
      current.findLast((item) => item.query === query)?.id === recovery.id
        ? current.filter((item) => item.query !== query)
        : current,
    );
  }, [observed, query, recovery]);
  // Keep the same base through a series of drops. A background refresh can already include some
  // of those writes, and applying them again before the last write settles can change their order.
  const base = local[0]?.base ?? confirmed;
  const plan =
    confirmed && base
      ? local.reduce(
          (current, move) => (move.rejected ? current : previewTimelineMove(current, move.ticketId, move.target)),
          base,
        )
      : undefined;
  return { plan, moveTicket };
}
