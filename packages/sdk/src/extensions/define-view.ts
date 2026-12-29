import type { ContributionDefinition, Localizable, WebviewViewBody } from "pst-api-contracts/extension-kernel";

/** What JSX produces. Described here, so that an extension with only webviews needs no React types. */
export type ViewLayout =
  | { readonly type: unknown; readonly props: unknown }
  | readonly ViewLayout[]
  | null
  | undefined
  | false;

/** A view built from the components in `@pstdio/sdk/extensions/components`. */
export interface ComposedViewBody {
  readonly kind: "composed";
  /** Read once, when the extension loads. It describes a layout, so hooks and HTML elements need a webview. */
  readonly render: () => ViewLayout;
}

export interface ViewDefinition<Id extends string = string> {
  readonly id: Id;
  readonly title: Localizable<string>;
  readonly icon?: string;
  /** `composed` for built-in components. `webview` for your own page, when no built-in component fits. */
  readonly body: ComposedViewBody | WebviewViewBody;
}

export type DefinedView<Id extends string = string> = ViewDefinition<Id> & ContributionDefinition<"view">;

export const defineView = <const Id extends string>(definition: ViewDefinition<Id>): DefinedView<Id> => ({
  ...definition,
  ref: { kind: "view", id: definition.id },
});
