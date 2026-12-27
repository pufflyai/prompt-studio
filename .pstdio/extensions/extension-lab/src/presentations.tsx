import { composeView } from "@pstdio/sdk/extensions/components";

export const actionBarPresentation = composeView("actionBar", ({ actions, notice }) => (
  <>
    {actions}
    {notice}
  </>
));

export const filePresentation = composeView("file", ({ header, editor }) => (
  <>
    {header}
    {editor}
  </>
));

export const treePresentation = composeView(
  "tree",
  ({ header, navigation, search, notice, nodes, footer, dialogs }) => (
    <>
      {header}
      {navigation}
      {search}
      {notice}
      {nodes}
      {footer}
      {dialogs}
    </>
  ),
);
