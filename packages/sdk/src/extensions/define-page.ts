import type {
  ContributionDefinition,
  Localizable,
  ModeRef,
  PageDocumentDeclaration,
  PageMainView,
  PageParamDefinition,
  PageRef,
  PageSlot,
  PageSlotRef,
  PlacementRef,
  PlacementTabPresentation,
  ResourceConstraint,
  ViewRef,
} from "pst-api-contracts/extension-kernel";
import { validatePageParamDefinitions } from "pst-api-contracts/extension-kernel";
import type { NoExtraFields } from "./define-contribution";

/** A route and the view it opens. The person using the app decides whether pages open in tabs. */
export interface PageDefinition {
  readonly id: string;
  readonly title: Localizable<string>;
  readonly icon?: string;
  readonly path: string;
  readonly mode: ModeRef;
  /** Sections, panels and buttons of the page belong in this view. */
  readonly view: ViewRef;
  /** The page above this one. A page that shows a resource needs one. */
  readonly parent?: PageRef;
  /** The kinds of resource that the page can show. */
  readonly resource?: ResourceConstraint;
  readonly document?: PageDocumentDeclaration;
  /** Values that the page keeps in its URL. The name `tab` belongs to the selected `<Tab>`. */
  readonly params?: Readonly<Record<string, PageParamDefinition>>;
  /** A live name and icon, such as the title of the open session. */
  readonly tab?: PlacementTabPresentation;
  /** The panel that shows the same content beside other pages. */
  readonly panelView?: PlacementRef;
  /** Keep the view open and pass it the next resource, instead of loading it again for each one. */
  readonly reuseViewForResources?: boolean;
}

type RequiredPageParent<Definition> = Definition extends { resource: unknown } ? { readonly parent: PageRef } : unknown;

const replacements = {
  main: 'Set its view with "view", and put sections in <Tabs> inside that view',
  slots: 'Put sections in <Tabs> and side panels in <Panel side="right"> inside its view',
  regionSettings: "The mode owns the settings of its regions",
};

const createPage = (definition: PageDefinition) => {
  for (const [name, replacement] of Object.entries(replacements))
    if (name in definition) throw new Error(`Page "${definition.id}" cannot set "${name}". ${replacement}`);
  if (definition.params && "tab" in definition.params)
    throw new Error(`Page "${definition.id}" cannot have a param named "tab". The URL keeps the selected <Tab> there`);
  validatePageParamDefinitions(definition.params);
  const { view, tab, reuseViewForResources, ...page } = definition;
  const main: PageMainView = {
    kind: "view",
    view,
    cardinality: "one",
    presentation: "page",
    ...(tab && { tab }),
    ...(reuseViewForResources !== undefined && { reuseViewForResources }),
  };
  const slots: readonly PageSlot[] = [];
  const panels: Readonly<Record<string, PageSlotRef>> = {};
  return { ...page, ref: { kind: "page" as const, id: definition.id }, main, slots, panels };
};

export const definePage = createPage as <const Definition extends PageDefinition>(
  definition: NoExtraFields<Definition, PageDefinition> & RequiredPageParent<Definition>,
) => ReturnType<typeof createPage> & ContributionDefinition<"page">;
