import { composeView } from "@pstdio/sdk/extensions/components";

export const controlsPresentation = composeView("controls", ({ notice, actions, fields, footer }) => (
  <>
    {notice}
    {actions}
    {fields}
    {footer}
  </>
));
