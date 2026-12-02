// Lay out Timeline lanes from the selected ticket tag.
import type { PlanRow, PlanTag } from "../contracts";

export interface Track {
  id: string;
  label: string;
}

export const unassignedTrack: Track = { id: "unassigned", label: "Unassigned" };

export const trackOptions = (property: PlanTag) => property.options.map(({ id, name }) => ({ id, label: name }));

// Rows take their column from the given list, so every graph part agrees on track positions.
export function trackLayout(list: Track[], grouped = true) {
  const indexOf = (row: Pick<PlanRow, "trackId">) =>
    Math.max(
      0,
      list.findIndex(({ id }) => id === (row.trackId ?? unassignedTrack.id)),
    );
  return { list, indexOf, grouped };
}

export function buildTracks(property: PlanTag | undefined, rows: PlanRow[], collapsed: readonly string[] = []) {
  const list = property ? trackOptions(property) : [];
  // Retain a collapsed Unassigned lane so its hidden tickets can be expanded again.
  if (
    !list.length ||
    collapsed.includes(unassignedTrack.id) ||
    rows.some(({ trackId }) => !list.some(({ id }) => id === trackId))
  )
    list.push(unassignedTrack);
  return trackLayout(list, Boolean(property));
}
