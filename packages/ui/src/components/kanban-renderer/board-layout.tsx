import { Stack } from "@chakra-ui/react";
import { Fragment, type ReactNode } from "react";

export interface BoardParts {
  toolbar: ReactNode;
  content: ReactNode;
  dialog: ReactNode;
}

export interface BoardCardParts {
  heading: ReactNode;
  title: ReactNode;
  properties: ReactNode;
}

export const BoardFrame = ({
  parts,
  toolbarPosition = "top",
}: {
  parts: BoardParts;
  toolbarPosition?: "top" | "bottom";
}) => (
  <Stack data-testid="kanban-renderer" height="100%" minH="0" gap="0" background="bg" overflow="hidden">
    {toolbarPosition === "top" ? parts.toolbar : null}
    {parts.content}
    {toolbarPosition === "bottom" ? parts.toolbar : null}
    {parts.dialog}
  </Stack>
);

export const BoardCardBody = ({
  parts,
  order,
}: {
  parts: BoardCardParts;
  order?: readonly (keyof BoardCardParts)[];
}) =>
  order ? (
    order.map((key) => <Fragment key={key}>{parts[key]}</Fragment>)
  ) : (
    <>
      {parts.heading}
      {parts.title}
      {parts.properties}
    </>
  );
