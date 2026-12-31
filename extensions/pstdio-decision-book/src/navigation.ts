import {
  defineCommand,
  definePage,
  defineView,
  l10n,
  packageAsset,
  params,
  type ViewRef,
  workbenchCommands,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { decisionKind, decisionLabel, matchesId } from "./decision-list";
import { actionBarPresentation } from "./presentations";
import { readIndex } from "./read-index";
import { changed } from "./records";
import { resolveWorkspace } from "./repository";
import { openTarget } from "./targets";

export const header = defineComponentView({
  id: "book-actions",
  title: l10n("book.actions", "Decision Book actions"),
  presentation: actionBarPresentation,
  source: {
    orientation: "horizontal" as const,
    refreshEvents: [changed],
    async query(ctx) {
      const { workspace } = await resolveWorkspace(ctx);
      return {
        items: [
          {
            id: "revisit",
            label: l10n("book.revisit", "Revisit decisions"),
            icon: "history",
            action: { kind: "dialog", page: { kind: "page", id: "revisit" } },
          },
          {
            id: "suggest",
            label: l10n("book.suggest", "Suggest an idea"),
            icon: "plus",
            action: {
              kind: "command",
              target: {
                command: workbenchCommands.openSessionDraft,
                params: {
                  label: "Suggest an idea",
                  text: `Help me develop this idea and capture it with pst pstdio.decision-book decisions capture --workspace-id ${workspace.id}. My idea is `,
                },
              },
            },
          },
        ],
      };
    },
  },
});
const webview = (id: string, title: string, path: string, actions?: ViewRef) =>
  defineView({
    id,
    title: l10n(`book.${id}`, title),
    header: actions ? { view: actions } : undefined,
    body: {
      kind: "webview",
      entry: packageAsset(path, import.meta.url),
      capabilities: [
        "commands.execute", "navigation.open", "clipboard.write", "placement.close", "preferences.get", "preferences.set",
      ],
    },
  });
export const view = webview("book", "Decision Book", "./view.tsx");
// Side panels show the same book content as the page view above.
export const panelView = webview("book-panel", "Decision Book", "./view.tsx");
export const tabs = [
  webview("decisions", "Decisions", "./decisions-view.ts", header.ref),
  webview("ideas", "Ideas", "./ideas-view.ts", header.ref),
  webview("conflicts", "Conflicts", "./conflicts-view.ts", header.ref),
  webview("guidelines", "Guidelines", "./guidelines-view.ts", header.ref),
];
export const page = definePage({
  id: "book",
  title: l10n("book.title", "Decision Book"),
  icon: "book-open",
  path: "book",
  mode: workbenchModes.project,
  main: { kind: "panels", landing: "decisions", fixedTabs: true },
  slots: tabs.map((tab, order) => ({
    id: tab.id,
    region: "main" as const,
    order,
    tab: { query: () => ({ label: tab.title }) },
    item: { kind: "view" as const, view: tab.ref, presence: "open" as const },
  })),
});
export const revisitPage = definePage({
  id: "revisit",
  title: l10n("book.revisit", "Revisit decisions"),
  path: "revisit",
  mode: workbenchModes.project,
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const openCommand = defineCommand({
  id: "open",
  title: l10n("book.open", "Open decision book"),
  cli: true,
  params: { reference: params.text() },
  async run(ctx, input) {
    if (input.reference) {
      const data = await readIndex(ctx);
      const row = data.decisions.find((item) => matchesId(item, input.reference!));
      if (!row) {
        throw new Error("Decision not found.");
      }

      ctx.navigation.open(openTarget(decisionKind(row), row.id, decisionLabel(row), ctx.projectId));
    } else ctx.navigation.open({ kind: "page", page: page.ref });
    return { opened: true };
  },
});
