import type { PlacementTabPresentation } from "@pstdio/sdk/extensions";
import { readIndex } from "./read-index";
import { resolveEntry, resourceSelection, resourceSpecs } from "./resource-catalog";
import { resourceTarget } from "./targets";

export const bookMenu: PlacementTabPresentation = {
  async query(ctx, { renderer }) {
    const data = renderer.resource ? await readIndex(ctx) : undefined;
    const { chapter } = resourceSelection(data, renderer.resource, renderer.pageParams ?? {});
    const spec = resourceSpecs.find((item) => item.id === renderer.resource?.type);
    const entry = data && spec ? resolveEntry(data, spec.id, renderer.resource?.id) : undefined;
    let label = renderer.resource?.label ?? "Decision Book";
    if (entry) label = spec?.id === "requirement" ? `${entry.id} ${entry.label}` : entry.label;
    return {
      label,
      menu: [
        {
          id: "create",
          rows: [
            { id: "rule", label: "New rule", icon: "plus" },
            { id: "chapter", label: "New chapter", icon: "plus" },
          ].map((item) => ({
            ...item,
            action: {
              kind: "page" as const,
              page: { kind: "page" as const, id: "book" },
              params: { chapter, review: String(renderer.pageParams?.review ?? ""), form: item.id },
            },
          })),
        },
      ],
    };
  },
};

export const decisionPanelMenu: PlacementTabPresentation = {
  async query(ctx, { renderer }) {
    const id = renderer.resource?.id;
    const entry = id && resolveEntry(await readIndex(ctx), "decision", id);
    if (!entry) return { label: renderer.resource?.label ?? "Decision" };
    return {
      label: entry.label,
      menu: [
        {
          id: "decision",
          rows: [
            {
              id: "open-page",
              label: "Open as page",
              icon: "arrow-up-right",
              action: resourceTarget("decision", entry.id, entry.label, ctx.projectId),
            },
          ],
        },
      ],
    };
  },
};
