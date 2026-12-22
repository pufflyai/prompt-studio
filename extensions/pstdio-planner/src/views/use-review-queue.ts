import { useLayoutEffect, useState } from "react";
import { reviewPageSize as size } from "../data/review-request-types";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import type { ReviewViewProps } from "./review-view";
import { usePlannerQuery } from "./use-planner-query";

const events = [plannerTicketsChanged, plannerSchemaChanged];

export function useReviewQueue(client: ReviewViewProps["client"]) {
  const [offset, setOffset] = useState(0);
  const [selectedId, select] = useState<string>();
  const [advance, setAdvance] = useState<{ id: string; index: number }>();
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
    if (!value) return;
    if (offset && offset >= value.page.filteredTotal) {
      setOffset(Math.max(0, Math.floor((value.page.filteredTotal - 1) / size) * size));
      return;
    }
    if (!advance) return;
    if (advance.id === selectedId && index !== -1) return;
    if (advance.id === selectedId) select(value.rows[Math.min(advance.index, value.rows.length - 1)]?.id);
    setAdvance(undefined);
  }, [value, offset, advance, selectedId, index]);

  const move = (next: number) => {
    select(undefined);
    setAdvance(undefined);
    setOffset(next);
  };
  return {
    items,
    current,
    total,
    offset,
    error,
    retry,
    select,
    move,
    onAnswered: () => {
      if (current) setAdvance({ id: current.id, index });
    },
  };
}
