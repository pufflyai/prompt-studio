import type { TimelineDropTarget, TimelineSection } from "./dependency-timeline.types";

// Let the regular graph layout place dependencies and make room in the new
// track. Keep the original boxes for hit testing until the user drops.
export const previewTimelineMove = (sections: TimelineSection[], id?: string, target?: TimelineDropTarget) => {
  if (!id || !target || target.beforeId === id) return sections;
  const source = sections.find((section) => section.items.some((item) => item.id === id));
  const destination = sections.find((section) => section.id === target.sectionId);
  const item = source?.items.find((item) => item.id === id);
  if (!item || !destination || destination.collapsed) return sections;
  return sections.map((section) => {
    if (section !== source && section !== destination) return section;
    const items = section.items.filter((entry) => entry.id !== id);
    if (section === destination) {
      const index = items.findIndex((entry) => entry.id === target.beforeId);
      items.splice(index < 0 ? items.length : index, 0, { ...item, trackId: target.trackId ?? item.trackId });
    }
    return { ...section, items };
  });
};
