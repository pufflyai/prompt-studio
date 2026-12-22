import {
  definePage,
  definePlacement,
  defineView,
  type Localizable,
  type ViewBody,
  workbenchModes,
} from "@pstdio/sdk/extensions";

export const plannerPage = (
  id: string,
  title: Localizable<string>,
  icon: string,
  body: Extract<ViewBody, { kind: "webview" }>,
  panel = false,
) => {
  const view = defineView({ id, title, icon, body });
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
    ...(panel ? { panelView: placement.ref } : {}),
  });
  return { view, page, placement, node: { id, label: title, icon, target: { kind: "page" as const, page: page.ref } } };
};
