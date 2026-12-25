import { composeView } from "@pstdio/sdk/extensions/components";

export const actionBarPresentation = composeView("actionBar", ({ actions, notice }) => (
  <>
    {actions}
    {notice}
  </>
));

export const chatPresentation = composeView("chat", ({ transcript, composer }) => (
  <>
    {transcript}
    {composer}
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
