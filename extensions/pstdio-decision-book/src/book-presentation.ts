import type { PlacementTabPresentation } from "@pstdio/sdk/extensions";
import { readIndex } from "./read-index";
import { resolveEntry, resourceSpecs } from "./resource-catalog";

export const bookTitle: PlacementTabPresentation = {
  async query(ctx, { renderer }) {
    const data = renderer.resource ? await readIndex(ctx) : undefined;
    const spec = resourceSpecs.find((item) => item.id === renderer.resource?.type);
    const entry = data && spec ? resolveEntry(data, spec.id, renderer.resource?.id) : undefined;
    let label = renderer.resource?.label ?? "Decision Book";
    if (entry) {
      label = "displayId" in entry ? `${entry.displayId} ${entry.label}` : entry.label;
    }
    return { label };
  },
};
