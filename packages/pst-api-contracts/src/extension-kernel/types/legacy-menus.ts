import type { ResourceMenuSlotDefinition } from "./composition";
import type { MenuContribution } from "./contributions";
import type { PagePlaceholder } from "./pages";
import type { PlacementTabMenuGroup, ViewMenuContribution } from "./views";

/** Menus that installed extensions declare apart from their views. The host shows them; new code uses `Action`. */
export interface LegacyCommandMenus {
  readonly menus?: readonly MenuContribution[];
}
export interface LegacyResourceMenus {
  readonly menuSlots?: readonly ResourceMenuSlotDefinition[];
}
export interface LegacyViewMenus {
  readonly viewMenus?: readonly ViewMenuContribution[];
}
type EmptyPage = Extract<PagePlaceholder, { view: unknown }>;
export type LegacyPagePlaceholder =
  | Exclude<PagePlaceholder, EmptyPage>
  | (Omit<EmptyPage, "breadcrumb"> & {
      readonly breadcrumb?: EmptyPage["breadcrumb"] & { readonly menu?: readonly PlacementTabMenuGroup[] };
    });
