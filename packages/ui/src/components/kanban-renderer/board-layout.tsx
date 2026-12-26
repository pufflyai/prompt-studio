import { Stack } from "@chakra-ui/react";
import { Fragment, type ReactNode } from "react";
import { ViewLayout } from "@/components/view-layout";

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
    <ViewLayout
      name="kanban"
      parts={
        toolbarPosition === "top" ? parts : { content: parts.content, toolbar: parts.toolbar, dialog: parts.dialog }
      }
    />
  </Stack>
);

export const BoardCardBody = ({
  parts,
  order,
}: {
  parts: BoardCardParts;
  order?: readonly (keyof BoardCardParts)[];
}) =>
  order ? order.map((key) => <Fragment key={key}>{parts[key]}</Fragment>) : <ViewLayout name="card" parts={parts} />;
