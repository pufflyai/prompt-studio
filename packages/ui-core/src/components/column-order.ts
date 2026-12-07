export type ColumnEdge = "before" | "after";

export const moveColumn = <T extends string>(order: T[], source: string, target: string, edge: ColumnEdge) => {
  const ids: readonly string[] = order;
  const from = ids.indexOf(source);
  const to = ids.indexOf(target);
  if (from < 0 || to < 0 || from === to) return order;
  const destination = to - Number(from < to) + Number(edge === "after");
  if (from === destination) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(destination, 0, order[from]);
  return next;
};
