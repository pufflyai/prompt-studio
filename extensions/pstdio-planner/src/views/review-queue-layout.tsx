import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { KanbanRendererCard } from "@pstdio/ui/kanban-renderer";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { PlannerReadError } from "./planner-read-error";
import { RequestWindowControls } from "./review-requests/request-window";
import type { ReviewViewProps } from "./review-view";

interface QueueLayoutProps {
  items: { id: string; shorthand: string; title: string }[];
  selectedId?: string;
  total?: number;
  offset: number;
  select: (id: string) => void;
  move: (offset: number) => void;
  error?: Error;
  retry: () => void;
  t: ReviewViewProps["t"];
  children?: ReactNode;
}

export function ReviewQueueLayout(props: QueueLayoutProps) {
  const { items, selectedId, total, offset, error, retry, select, move, t, children } = props;
  const detail = useRef<HTMLDivElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const lastSelection = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (selectedId && selectedId !== lastSelection.current) detail.current?.focus();
    if (lastSelection.current && total === 0) empty.current?.focus();
    lastSelection.current = selectedId;
  }, [selectedId, total]);
  const label = t("reviewQueue.pending", "Pending reviews");
  if (total === 0 && !error)
    return (
      <Box h="full" ref={empty} tabIndex={-1}>
        <EmptyState title={t("reviewQueue.empty", "No pending reviews")} />
      </Box>
    );
  return (
    <Flex h="full" minH="0" direction={{ base: "column", md: "row" }}>
      <Stack
        as="nav"
        aria-label={label}
        position="relative"
        gap="sm"
        p="md"
        minH="0"
        minW="0"
        w={{ base: "full", md: "1/3" }}
        h={{ base: "40%", md: "full" }}
        borderEndWidth={{ base: "0", md: "1px" }}
        borderBottomWidth={{ base: "1px", md: "0" }}
      >
        <Text textStyle="label/M/medium">
          {label}
          {total !== undefined && ` (${total})`}
        </Text>
        <RequestWindowControls
          result={total === undefined ? undefined : { total, hasNext: offset + items.length < total }}
          offset={offset}
          move={move}
          t={t}
        />
        <ScrollArea flex="1" minH="0">
          <Stack gap="sm">
            {total === undefined && !error && <Text role="status">{t("reviewQueue.loading", "Loading tickets…")}</Text>}
            {items.map((item) => (
              <KanbanRendererCard
                key={item.id}
                title={item.title}
                eyebrow={item.shorthand}
                isSelected={selectedId === item.id}
                onClick={() => select(item.id)}
                customSlots={[
                  <Button
                    key="review"
                    size="xs"
                    variant="outline"
                    aria-pressed={selectedId === item.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      select(item.id);
                    }}
                    aria-label={t("reviewQueue.reviewTicket", "Review {{title}}", { title: item.title })}
                  >
                    {t("reviewQueue.review", "Review")}
                  </Button>,
                ]}
              />
            ))}
          </Stack>
        </ScrollArea>
        <PlannerReadError
          dismissible={total !== undefined}
          retryLabel={t("requests.retry", "Retry")}
          error={error}
          retry={retry}
        />
      </Stack>
      <Box
        flex="1"
        role="region"
        aria-label={t("reviewQueue.detail", "Ticket decisions")}
        minH="0"
        minW="0"
        tabIndex={-1}
        ref={detail}
      >
        {children ?? <EmptyState title={t("reviewQueue.choose", "Choose a ticket to review")} />}
      </Box>
    </Flex>
  );
}
