import { composeView } from "@pstdio/sdk/extensions/components";

export const controlsPresentation = composeView("controls", ({ notice, actions, fields, footer }) => (
  <>
    {notice}
    {actions}
    {fields}
    {footer}
  </>
));

export const filePresentation = composeView("file", ({ header, editor }) => (
  <>
    {header}
    {editor}
  </>
));

export const kanbanPresentation = composeView(
  "kanban",
  ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  ),
  ({ heading, title, properties }) => (
    <>
      {heading}
      {title}
      {properties}
    </>
  ),
);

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
