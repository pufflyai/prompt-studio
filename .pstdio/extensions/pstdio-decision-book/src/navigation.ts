import {
  defineCommand,
  definePage,
  defineView,
  l10n,
  packageAsset,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { bookSections } from "./book-presentation";
import { readIndex } from "./read-index";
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
const tabs = [
  webview("decisions", "Decisions", "./decisions-view.ts"),
  webview("ideas", "Ideas", "./ideas-view.ts"),
  webview("conflicts", "Conflicts", "./conflicts-view.ts"),
  webview("pending", "Pending changes", "./pending-view.ts"),
  webview("glossary", "Glossary", "./glossary-view.ts"),
];
export const sections = bookSections(tabs);
export const page = definePage({
  id: "book",
  title: l10n("book.title", "Decision Book"),
  icon: "book-open",
  path: "book",
  params: { term: { type: "string" } },
  mode: workbenchModes.project,
  view: sections.ref,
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
