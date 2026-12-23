import type { Localizable } from "../l10n";
import type { ContributionDefinition, StatusBarSlotRef, ViewRef } from "./contribution-identity";
import type { WhenExpression } from "./contributions";
import type { NavigationItemContribution } from "./views";

export interface StatusBarItemContribution extends ContributionDefinition<"status-bar-item"> {
  /** Custom content drawn in the status bar. Omit it to show `label` and `icon` as a native button. */
  readonly view?: ViewRef;
  /** Native button text, used when `view` is omitted. Requires `popover`. */
  readonly label?: Localizable<string>;
  readonly icon?: string;
  /** Detail view opened above this item. The host owns placement outside the status iframe. */
  readonly popover?: ViewRef;
  /** Show unseen activity on the native button, as on a navigation item. */
  readonly activity?: NavigationItemContribution["activity"];
  readonly slot: StatusBarSlotRef;
  readonly order?: number;
  readonly when?: WhenExpression;
}
