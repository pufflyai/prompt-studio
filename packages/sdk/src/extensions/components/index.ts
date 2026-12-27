import {
  isViewPresentation,
  type NativeViewKind,
  type ViewBody,
  type ViewContribution,
  type ViewPresentation,
} from "pst-api-contracts/extension-kernel";
import { createView, type NoExtraFields } from "../define-contribution";

import { compose, type Layout } from "./layout";

export { Action, Activity, Filters, Include, Live, Panel, renderView, Spacer, Views } from "./content";
export { Column, Row } from "./layout";

/** Compose a pure JSX template at declaration time. Stateful slots are supplied by the workbench at mount. */
export const composeView = <K extends NativeViewKind>(
  kind: K,
  layout: Layout<K>,
  card?: K extends "kanban" ? Layout<"card"> : never,
) => {
  const presentation = { kind, layout: compose(kind, layout), ...(card && { card: compose("card", card) }) };
  if (!isViewPresentation(presentation))
    throw new Error(`Compose each ${kind} view part exactly once in a bounded layout`);
  return presentation;
};

type Source<K extends NativeViewKind> = Omit<Extract<ViewBody, { kind: K }>, "kind">;
type ComponentView<K extends NativeViewKind, S> = Omit<ViewContribution, "ref" | "body" | "presentation"> & {
  presentation: ViewPresentation & { kind: K };
  source: NoExtraFields<S, Source<K>>;
};

type DeclaredView<K extends NativeViewKind, S> = Omit<ViewContribution, "body" | "presentation"> & {
  presentation: ViewPresentation & { kind: K };
  body: S & { kind: K } & (K extends "kanban" | "resourceList" | "dataTable"
      ? { queryMode?: "paged" | "static" }
      : unknown);
};

/** Keep existing references and native source callbacks for extensions using JSX. */
export function defineComponentView<K extends NativeViewKind, S extends Source<K>, Id extends string>(
  view: ComponentView<K, S> & { id: Id },
): DeclaredView<K, S> & { id: Id };
export function defineComponentView({
  source,
  presentation,
  ...view
}: Omit<ViewContribution, "ref" | "body" | "presentation"> & { presentation: ViewPresentation; source: object }) {
  if (!isViewPresentation(presentation)) throw new Error("Invalid view presentation");
  return createView({ ...view, presentation, body: { ...source, kind: presentation.kind } as ViewBody });
}

export {
  NavigationAction,
  renderGroup,
  renderTreeRow,
  Section,
  TreeAction,
} from "./dynamic-actions";
