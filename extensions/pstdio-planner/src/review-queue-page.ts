import { definePage, defineView, l10n, packageAsset, workbenchModes } from "@pstdio/sdk/extensions";

export const createReviewQueuePage = (baseUrl: string) => {
  const id = "review-queue";
  const title = l10n("reviewQueue.title", "Review Queue");
  const icon = "list-checks";
  const view = defineView({
    id,
    title,
    icon,
    body: {
      kind: "webview",
      entry: packageAsset("./src/views/review-queue.tsx", baseUrl),
      capabilities: ["commands.query", "commands.execute"],
    },
  });
  const page = definePage({
    id,
    title,
    icon,
    path: id,
    mode: workbenchModes.project,
    slots: [],
    main: { kind: "view", view: view.ref, presentation: "page", cardinality: "one" },
  });
  return { view, page, node: { id, label: title, icon, target: { kind: "page" as const, page: page.ref } } };
};
