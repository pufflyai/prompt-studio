import type { PlacementTabPresentation, ViewContribution } from "@pstdio/sdk/extensions";
import { Live, NavigationAction, renderView, Section } from "@pstdio/sdk/extensions/components";
import { decisionKind } from "./decision-list";
import { readIndex } from "./read-index";
import { resolveEntry, resourceSpecs } from "./resource-catalog";
import { resourceTarget } from "./targets";

export const bookTitle: PlacementTabPresentation = {
  async query(ctx, { renderer }) {
    const data = renderer.resource ? await readIndex(ctx) : undefined;
    const spec = resourceSpecs.find((item) => item.id === renderer.resource?.type);
    const entry = data && spec ? resolveEntry(data, spec.id, renderer.resource?.id) : undefined;
    let label = renderer.resource?.label ?? "Decision Book";
    if (entry) label = spec?.id === "requirement" ? `${entry.id} ${entry.label}` : entry.label;
    return { label };
  },
};

export const renderBook = (view: ViewContribution) =>
  renderView(view, (body) => (
    <>
      <Live>
        {async (ctx, { renderer }) => {
          if (!["decision", "idea"].includes(renderer.resource?.type ?? "")) return null;
          const id = renderer.resource?.id;
          const data = await readIndex(ctx);
          const record = data.decisions.find((item) => item.id === id);
          const type = record ? decisionKind(record) : "decision";
          const entry = id && resolveEntry(data, type, id);
          if (!entry) return null;
          return (
            <Section id="decision">
              <NavigationAction
                id="open-page"
                label="Open as page"
                icon="arrow-up-right"
                action={resourceTarget(type, entry.id, entry.label, ctx.projectId)}
              />
            </Section>
          );
        }}
      </Live>
      {body}
    </>
  ));
