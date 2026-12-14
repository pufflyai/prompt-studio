import type { PlacementTabPresentation } from "@pstdio/sdk/extensions";
import { decisionKind } from "./decision-list";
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
    const data = await readIndex(ctx);
    const record = data.decisions.find((item) => item.id === id);
    const type = record ? decisionKind(record) : "decision";
    const entry = id && resolveEntry(data, type, id);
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
              action: resourceTarget(type, entry.id, entry.label, ctx.projectId),
            },
          ],
        },
      ],
    };
  },
};
