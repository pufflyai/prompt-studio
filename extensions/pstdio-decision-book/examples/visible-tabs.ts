// Allocate the overflow trigger before choosing visible tabs. Keep their source order.
export const visibleTabs = (width: number, count: number, selected: number) => {
  const minimum = 80;
  const trigger = 40;
  const slots = width >= count * minimum ? count : Math.max(0, Math.floor((width - trigger) / minimum));
  const indices = Array.from({ length: slots }, (_, n) => n);
  if (slots && selected >= slots && selected < count) indices[slots - 1] = selected;
  return indices;
};
