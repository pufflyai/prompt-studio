import { composeView } from "@pstdio/sdk/extensions/components";

export const actionBarPresentation = composeView("actionBar", ({ actions, notice }) => (
  <>
    {actions}
    {notice}
  </>
));
