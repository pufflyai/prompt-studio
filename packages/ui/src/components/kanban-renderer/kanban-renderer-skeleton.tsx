import { HStack, Skeleton, type SkeletonProps, Stack, useSlotRecipe } from "@chakra-ui/react";
import { computePaddingLeft } from "../list-row/list-row-root-props";
import type { KanbanRendererSettings } from "./types";

interface KanbanRendererSkeletonProps {
  viewMode: KanbanRendererSettings["viewMode"];
}

// Fixed widths keep the placeholder layout identical on every mount.
const columnLabelWidths = ["4rem", "3rem", "5rem", "3.5rem"];
const cardTitleWidths = [["full", "7.5rem"], ["full"], ["full", "6rem"], ["full", "8.75rem"]];
const rowTitleWidths = ["20rem", "15rem", "17.5rem", "12.5rem", "22.5rem", "16.25rem"];

const Bar = (props: SkeletonProps) => <Skeleton height="3" borderRadius="xs" flexShrink={0} {...props} />;

const ViewBarSkeleton = () => (
  <HStack height="view-bar" gap="sm" paddingX="xs" borderBottomWidth="1px" borderColor="border.subtle">
    <Bar width="4.5rem" />
    <Bar width="3.5rem" />
    <Bar width="4rem" />
  </HStack>
);

export const KanbanCardSkeleton = ({ titleWidths = cardTitleWidths[0] }: { titleWidths?: string[] }) => (
  <Stack gap="xs" padding="compact" borderRadius="compact" borderWidth="1px" borderColor="border" background="bg">
    <Bar width="2rem" height="2.5" />
    {titleWidths.map((width) => (
      <Bar key={width} width={width} />
    ))}
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)" }}>
      <Bar width="2.75rem" height="4" />
      <Bar width="1.75rem" height="4" />
    </div>
  </Stack>
);

const BoardSkeleton = () => {
  const columnStyles = useSlotRecipe({ key: "kanbanBoardColumn" })();
  return (
    <div
      className="pstdio-row"
      style={{
        flex: "1",
        minHeight: 0,
        alignItems: "stretch",
        gap: "var(--pstdio-space-md)",
        padding: "var(--pstdio-space-md)",
        overflow: "hidden",
      }}
    >
      {columnLabelWidths.map((labelWidth, column) => (
        <Stack
          key={column}
          gap="xs"
          css={columnStyles.root}
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="sm"
          background="bg.subtle"
          minW="260px"
          flex="1 0 260px"
        >
          <HStack css={columnStyles.header} minH="1.5rem" gap="2xs">
            <Skeleton boxSize="3.5" borderRadius="full" />
            <Bar width={labelWidth} />
          </HStack>
          {Array.from({ length: 3 - (column % 2) }, (_, card) => (
            <Stack key={card} css={columnStyles.entry}>
              <KanbanCardSkeleton titleWidths={cardTitleWidths[(column + card) % cardTitleWidths.length]} />
            </Stack>
          ))}
        </Stack>
      ))}
    </div>
  );
};

const KanbanListRowSkeleton = ({ titleWidth }: { titleWidth: string }) => (
  <div
    className="pstdio-row"
    style={{
      height: "2.125rem",
      gap: "var(--pstdio-space-md)",
      paddingInline: "var(--pstdio-space-lg)",
      borderBottomWidth: "1px",
      borderBottomStyle: "solid",
      borderColor: "var(--pstdio-border-subtle)",
    }}
  >
    <Skeleton boxSize="4" borderRadius="full" flexShrink={0} />
    <Bar width="2rem" height="2.5" />
    <Bar width={titleWidth} maxW="50%" />
    <Bar width="2.75rem" height="4" marginLeft="auto" />
    <Bar width="2.25rem" height="2.5" />
  </div>
);

export const KanbanListSkeletonRows = ({ count, depth = 0 }: { count: number; depth?: number }) => (
  <Stack gap="0" paddingInlineStart={computePaddingLeft(depth)}>
    {Array.from({ length: count }, (_, row) => (
      <KanbanListRowSkeleton key={row} titleWidth={rowTitleWidths[row % rowTitleWidths.length]} />
    ))}
  </Stack>
);

/** Stands in for the whole renderer until it knows its views and fields, so no label shows a raw id. */
export const KanbanRendererSkeleton = (props: KanbanRendererSkeletonProps) => {
  const { viewMode } = props;
  return (
    <Stack
      role="region"
      aria-busy="true"
      aria-label="Loading"
      height="100%"
      minH="0"
      gap="0"
      background="bg"
      overflow="hidden"
    >
      <ViewBarSkeleton />
      {viewMode === "board" ? (
        <BoardSkeleton />
      ) : (
        <div className="pstdio-stack" style={{ flex: "1", minHeight: 0, gap: 0, overflow: "hidden" }}>
          <KanbanListSkeletonRows count={12} />
        </div>
      )}
    </Stack>
  );
};
