import { Column, composeView, Row } from "@pstdio/sdk/extensions/components";

/** Cards read like an observing list: the name first, then the catalogue number beside the details. */
export const planLayout = composeView(
  "kanban",
  ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  ),
  ({ heading, title, properties }) => (
    <Column>
      {title}
      <Row>
        {heading}
        {properties}
      </Row>
    </Column>
  ),
);

/** Paging sits beside the filters, which leaves the whole height below for rows. */
export const logLayout = composeView("dataTable", ({ toolbar, content, pagination }) => (
  <>
    <Row>
      {toolbar}
      {pagination}
    </Row>
    {content}
  </>
));

/** The search field stays under the list, close to the footer controls. */
export const catalogueLayout = composeView("tree", ({ header, navigation, search, notice, nodes, footer, dialogs }) => (
  <>
    {header}
    {navigation}
    {notice}
    {nodes}
    {search}
    {footer}
    {dialogs}
  </>
));

export const exposureLayout = composeView("controls", ({ notice, actions, fields, footer }) => (
  <>
    {notice}
    {fields}
    {actions}
    {footer}
  </>
));
