import type { ViewFilterGroup } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { adjacentPlanWindow, PLAN_WINDOW_SIZE } from "./plan-window";
import { useTimelinePresentation } from "./timeline-presentation";
import { type PlanClient, planEvents } from "./use-plan";
import { usePlannerQuery } from "./use-planner-query";
import { useTimelineMoves } from "./use-timeline-moves";

const viewer = () => ({
  locale: navigator.language,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  now: new Date().toISOString(),
});

export function usePlanWindow(client: PlanClient, filter: ViewFilterGroup, search: string, ready: boolean) {
  const { value: display } = useTimelinePresentation();
  const scope = JSON.stringify({ filter, search, display, ready });
  const [window, setWindow] = useState(() => ({ client, scope, offset: 0, viewer: viewer() }));
  let current = window;
  if (current.scope !== scope || current.client !== client) {
    current = { client, scope, offset: 0, viewer: viewer() };
    setWindow(current);
  }
  // The viewer clock belongs to this selection, including its subsequent pages.
  const query = client.commands["timeline.plan.read"].query(
    {
      filter,
      display,
      // The schema query owns saved views; a page needs only its ticket window.
      includeSavedViews: false,
      page: {
        limit: PLAN_WINDOW_SIZE,
        offset: current.offset,
        fields: ["title", "id"],
        search,
        viewer: current.viewer,
      },
    },
    { events: planEvents },
  );
  const { value, error, retry } = usePlannerQuery(client, query, ready);
  const [displayed, setDisplayed] = useState({ client, scope, query, value });
  let retained = displayed;
  if (
    displayed.client !== client ||
    displayed.scope !== scope ||
    (ready && value !== undefined && (displayed.query !== query || displayed.value !== value)) ||
    (!ready && displayed.value !== undefined)
  ) {
    retained = { client, scope, query, value: ready ? value : undefined };
    setDisplayed(retained);
  }
  // Keep one bounded window while its neighbour loads, within this exact selection and host only.
  const { value: retainedValue } = usePlannerQuery(client, retained.query, ready && retained.query !== query);
  const { plan, moveTicket } = useTimelineMoves(
    client,
    retained.query,
    ready ? (value ?? retainedValue ?? retained.value) : undefined,
  );
  const loading = !ready || !value;
  const move = (direction: "previous" | "next") => {
    if (loading) return;
    const next = adjacentPlanWindow(current.offset, direction, Boolean(plan?.page.cursor));
    if (next !== current.offset) setWindow({ ...current, offset: next });
  };
  return {
    plan,
    error,
    retry,
    moveTicket,
    paging: { offset: current.offset, loading, hasNext: Boolean(plan?.page.cursor), move },
  };
}
