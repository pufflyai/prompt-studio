import {
  defineCommand,
  definePage,
  defineView,
  l10n,
  packageAsset,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { bookMenu } from "./book-menu";

import { readIndex } from "./read-index";

import { ruleTarget } from "./targets";

export const view = defineView({
  id: "book",
  title: l10n("book.title", "Decision Book"),
  body: {
    kind: "webview",
    entry: packageAsset("./view.tsx", import.meta.url),
    capabilities: ["commands.execute", "editing.session", "navigation.open", "page.params.update", "clipboard.write"],
  },
});
export const page = definePage({
  id: "book",
  title: l10n("book.title", "Decision Book"),
  icon: "book-open",
  path: "book",
  mode: workbenchModes.project,
  params: {
    chapter: { type: "number", default: 1 },
    review: { type: "string", default: "" },
    form: { type: "string", default: "", values: ["", "rule", "chapter", "finding"] },
  },
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page", tab: bookMenu },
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
      const rule = data.rules.find((item) => item.ref === input.reference);
      if (!rule) throw new Error("Requirement not found.");
      ctx.navigation.open(
        ruleTarget(rule.ref, rule.title, ctx.projectId, data.chapters.find((chapter) => chapter.id === rule.chapter)!),
      );
    } else ctx.navigation.open({ kind: "page", page: page.ref });
    return { opened: true };
  },
});
