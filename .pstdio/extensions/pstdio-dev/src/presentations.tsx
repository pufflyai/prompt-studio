import { composeView } from "@pstdio/sdk/extensions/components";

export const controlsPresentation = composeView("controls", ({ notice, actions, fields, footer }) => (
  <>
    {notice}
    {actions}
    {fields}
    {footer}
  </>
));

export const dataTablePresentation = composeView("dataTable", ({ toolbar, content, pagination }) => (
  <>
    {toolbar}
    {content}
    {pagination}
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
