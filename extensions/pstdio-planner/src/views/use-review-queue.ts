import { useLayoutEffect, useState } from "react";
import { reviewPageSize as size } from "../data/review-request-types";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import type { ReviewViewProps } from "./review-view";
import { usePlannerQuery } from "./use-planner-query";
import { useReviewPage } from "./use-review-page";

const events = [plannerTicketsChanged, plannerSchemaChanged];

export function useReviewQueue(client: ReviewViewProps["client"]) {
  const [offset, setOffset] = useState(0);
  const [selection, setSelection] = useState<{ id?: string; advance?: number }>({});
  const { id: selectedId, advance } = selection;
  const query = client.commands["tickets.page"].query(
    {
      filter: {
        conjunction: "and",
        rules: [{ attributeId: "reviewRequests", condition: "is-any-of", value: ["requested"] }],
      },
      sorts: [{ attributeId: "created", direction: "desc" }],
      fields: ["title"],
      page: { limit: size, offset },
    },
    { events },
  );
  const { value, error, retry } = usePlannerQuery(client, query);
  const outside = useReviewPage(query, value, error, offset, setOffset);
  const rows = value?.rows ?? [];
  const total = value?.page.filteredTotal;
  const index = rows.findIndex((row) => row.id === selectedId);
  const current = rows[index];
  const items = rows.map(({ id, resource, values }) => ({
    id,
    shorthand: resource.shorthand,
    title: String(values.title ?? resource.shorthand),
  }));

  // Both reads observe tickets.changed. The answer and the refreshed page can arrive in either order.
  useLayoutEffect(() => {
    if (!value || outside || advance === undefined || index !== -1) return;
    setSelection({ id: value.rows[Math.min(advance, value.rows.length - 1)]?.id });
  }, [value, outside, advance, index]);

  const move = (next: number) => {
    setSelection({});
    setOffset(next);
  };
  return {
    items,
    current,
    total,
    offset,
    error,
    retry,
    select: (id: string) => setSelection({ id }),
    move,
    onAnswered: (reconciled = false) => {
      if (reconciled && !query.isDisposed()) void query.refresh().catch(() => {});
      // Each selection owns its pending advance. A late save cannot replace a newer one,
      // even if the user has since selected the original ticket again.
      if (current) setSelection((active) => (active === selection ? { id: current.id, advance: index } : active));
    },
  };
}
