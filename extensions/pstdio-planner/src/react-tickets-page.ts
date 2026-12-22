import { definePage, definePlacement, defineView, l10n, packageAsset, workbenchModes } from "@pstdio/sdk/extensions";

export const createReactTickets = (baseUrl: string) => {
  const id = "react-tickets";
  const title = l10n("reactTickets.title", "Tickets (React)");
  const icon = "square-kanban";
  const view = defineView({
    id,
    title,
    icon,
    body: {
      kind: "webview",
      entry: packageAsset("./src/views/react-tickets.tsx", baseUrl),
      capabilities: ["commands.query", "commands.execute", "navigation.open", "files.upload"],
    },
  });
  const placement = definePlacement({
    id,
    mode: workbenchModes.project,
    region: "side",
    item: { kind: "view", view: view.ref, presence: "closed" },
    mountStrategy: "keep-mounted",
  });
  const page = definePage({
    id,
    title,
    icon,
    path: id,
    mode: workbenchModes.project,
    slots: [],
    main: { kind: "view", view: view.ref, presentation: "page", cardinality: "one" },
    panelView: placement.ref,
  });
  return { view, page, placement, node: { id, label: title, icon, target: { kind: "page" as const, page: page.ref } } };
};
