import { composeView } from "@pstdio/sdk/extensions/components";

export const dataTablePresentation = composeView("dataTable", ({ toolbar, content, pagination }) => (
  <>
    {toolbar}
    {content}
    {pagination}
  </>
));

export const filePresentation = composeView("file", ({ header, editor }) => (
  <>
    {header}
    {editor}
  </>
));
