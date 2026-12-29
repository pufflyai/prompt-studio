import {
  type DefinedView,
  defineView,
  l10n,
  type PlacementTabPresentation,
  workbenchCommands,
} from "@pstdio/sdk/extensions";
import { Action, Include, Live, Section, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { decisionKind } from "./decision-list";
import { readIndex } from "./read-index";
import { changed } from "./records";
import { resolveWorkspace } from "./repository";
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

export const renderBook = (view: DefinedView) =>
  defineView({
    id: "book-panel",
    title: view.title,
    body: {
      kind: "composed",
      render: () => (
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
                  <Action
                    id="open-page"
                    label="Open as page"
                    icon="arrow-up-right"
                    open={resourceTarget(type, entry.id, entry.label, ctx.projectId)}
                  />
                </Section>
              );
            }}
          </Live>
          <Include view={view} />
        </>
      ),
    },
  });

export const bookSections = (sections: DefinedView[]) =>
  defineView({
    id: "book-sections",
    title: l10n("book.title", "Decision Book"),
    body: {
      kind: "composed",
      render: () => (
        <>
          <Live refreshEvents={[changed]}>
            {async (ctx) => {
              const { workspace } = await resolveWorkspace(ctx);
              return (
                <Section id="book-actions">
                  <Action
                    id="revisit"
                    label={l10n("book.revisit", "Revisit decisions")}
                    icon="history"
                    open={{ kind: "dialog", page: { kind: "page", id: "revisit" } }}
                  />
                  <Action
                    id="suggest"
                    label={l10n("book.suggest", "Suggest an idea")}
                    icon="plus"
                    command={workbenchCommands.openSessionDraft}
                    params={{
                      label: "Suggest an idea",
                      text: `Help me develop this idea and capture it with pst pstdio.decision-book decisions capture --workspace-id ${workspace.id}. My idea is `,
                    }}
                  />
                </Section>
              );
            }}
          </Live>
          <Tabs default="decisions">
            {sections.map((section) => (
              <Tab key={section.id} id={section.id} title={section.title}>
                <Include view={section} />
              </Tab>
            ))}
          </Tabs>
        </>
      ),
    },
  });
