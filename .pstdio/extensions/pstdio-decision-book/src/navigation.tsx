import {
  defineCommand,
  definePage,
  defineView,
  l10n,
  packageAsset,
  params,
  workbenchCommands,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Action, Include, Live, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { readIndex } from "./read-index";
import { changed } from "./records";
import { resolveWorkspace } from "./repository";
import { ruleTarget } from "./targets";

const webview = (id: string, title: string, path: string) =>
  defineView({
    id,
    title: l10n(`book.${id}`, title),
    body: {
      kind: "webview",
      entry: packageAsset(path, import.meta.url),
      capabilities: ["commands.execute", "navigation.open", "clipboard.write", "placement.close"],
    },
  });
export const view = webview("book", "Decision Book", "./view.tsx");
export const panelContent = webview("book-panel", "Decision Book", "./view.tsx");
const tabs = [
  webview("decisions", "Decisions", "./decisions-view.ts"),
  webview("ideas", "Ideas", "./ideas-view.ts"),
  webview("conflicts", "Conflicts", "./conflicts-view.ts"),
  webview("pending", "Pending changes", "./pending-view.ts"),
  webview("glossary", "Glossary", "./glossary-view.ts"),
];
export const bookView = defineView({
  id: "book-page",
  title: l10n("book.title", "Decision Book"),
  icon: "book-open",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Live refreshEvents={[changed]}>
          {async (ctx) => {
            const { workspace } = await resolveWorkspace(ctx);
            return (
              <>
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
              </>
            );
          }}
        </Live>
        <Tabs>
          {tabs.map((tab) => (
            <Tab key={tab.id} id={tab.id} title={tab.title}>
              <Include view={tab} />
            </Tab>
          ))}
        </Tabs>
      </>
    ),
  },
});
export const page = definePage({
  id: "book",
  title: l10n("book.title", "Decision Book"),
  icon: "book-open",
  path: "book",
  params: { term: { type: "string" } },
  mode: workbenchModes.project,
  view: bookView.ref,
});
export const revisitPage = definePage({
  id: "revisit",
  title: l10n("book.revisit", "Revisit decisions"),
  path: "revisit",
  mode: workbenchModes.project,
  view: view.ref,
});
export const openCommand = defineCommand({
  id: "open",
  title: l10n("book.open", "Open decision book"),
  cli: true,
  params: { reference: params.text() },
  async run(ctx, input) {
    if (input.reference) {
      const data = await readIndex(ctx);
      const rule = data.rules.find((item) => item.ref === input.reference);
      if (!rule) throw new Error("Requirement not found.");
      ctx.navigation.open(
        ruleTarget(rule.ref, rule.title, ctx.projectId, data.chapters.find((chapter) => chapter.id === rule.chapter)!),
      );
    } else ctx.navigation.open({ kind: "page", page: page.ref });
    return { opened: true };
  },
});
