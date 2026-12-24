import type { NavigationTarget } from "@pstdio/sdk/extensions";
import { ActionGroup, composeTabActions, NavigationAction } from "@pstdio/sdk/extensions/components";
export const decisionTabActions = (target: NavigationTarget) =>
  composeTabActions(
    <ActionGroup id="decision">
      <NavigationAction id="open-page" label="Open as page" icon="arrow-up-right" action={target} />
    </ActionGroup>,
  );
