import { Box, Button, Flex, Text } from "@chakra-ui/react";
import type { CollectionBadgeItem, KanbanRendererAttributeDescriptor, NavigationTarget } from "@pstdio/sdk/extensions";
import { UnresolvedSubmissionError } from "@pstdio/ui";
import {
  type AttributeDescriptor,
  CollectionBadge,
  KanbanRenderer,
  type KanbanRendererProps,
  type KanbanRendererViewsSource,
} from "@pstdio/ui/kanban-renderer";
import { useLayoutEffect, useRef, useState } from "react";
import { resourceLinkTarget } from "../data/resource-link-target";
import { REVIEW_REQUEST_ITEMS_ATTRIBUTE } from "../data/review-request-summary";
import type { presentTicketDetails } from "../data/ticket-presentation";
import { createTicketFormConfig, localizeTicketFormOption, localizeTicketFormValue } from "../ticket-create-form";
import { PlannerReadError } from "./planner-read-error";
import { type ReviewDraft, ReviewDrafts } from "./review-requests/review-drafts";
import { defineReviewView, type ReviewViewProps } from "./review-view";
import { TicketRequests } from "./ticket-requests";
import { useTicketBoard, useTicketWindow } from "./use-ticket-board";

type Row = ReturnType<typeof presentTicketDetails>["rows"][number];
type Props = ReviewViewProps &
  ReturnType<typeof useTicketBoard> & {
    initial: KanbanRendererViewsSource["views"][number];
    viewsSource: KanbanRendererViewsSource;
  };
const attribute = (
  field: KanbanRendererAttributeDescriptor,
  t: Props["t"],
  open: (target: NavigationTarget) => void,
  review: (id: string, history: boolean) => void,
): AttributeDescriptor => {
  const { type, display, label, ...rest } = field;
  const items = display?.itemsAttributeId;
  return {
    ...rest,
    label: localizeTicketFormValue(label, t),
    type:
      type.kind === "enum" || type.kind === "enum-multi"
        ? { kind: type.kind, options: type.options.map((option) => localizeTicketFormOption(option, t, open)) }
        : type,
    ...(items
      ? {
          render: (_value, row) => {
            const activate = ({ action }: CollectionBadgeItem) => {
              if (items === REVIEW_REQUEST_ITEMS_ATTRIBUTE)
                return () => review(row.id, row.attributes.reviewRequests !== "requested");
              if (action) return () => open(action);
            };
            const badges = row.attributes[items] as CollectionBadgeItem[] | undefined;
            return (
              <Flex gap="xs" wrap="wrap">
                {badges?.map((item) => (
                  <CollectionBadge
                    key={item.id}
                    label={item.label}
                    icon={item.icon}
                    color={item.color}
                    tooltip={item.tooltip}
                    onClick={activate(item)}
                  />
                ))}
              </Flex>
            );
          },
        }
      : {}),
  };
};
function ParentLane({ lane, t }: { lane: ReturnType<typeof useTicketWindow>["parents"]; t: Props["t"] }) {
  return (
    <Flex gap="xs" overflowX="auto" p="xs" alignItems="center">
      <Button size="xs" variant={!lane.id ? "solid" : "ghost"} onClick={() => lane.select()}>
        {t("reactTickets.all", "All tickets")}
      </Button>
      {lane.first && (
        <Button size="xs" variant="outline" onClick={lane.first}>
          {t("reactTickets.first", "First parents")}
        </Button>
      )}
      {lane.rows.map((row) => (
        <Button
          size="xs"
          key={row.id}
          aria-pressed={lane.id === row.id}
          variant={lane.id === row.id ? "solid" : "outline"}
          onClick={() => lane.select(row.id)}
        >
          {row.title}
        </Button>
      ))}
      {lane.more && (
        <Button size="xs" variant="outline" onClick={lane.more}>
          {t("reactTickets.more", "More parents")}
        </Button>
      )}
      <PlannerReadError error={lane.error} retry={lane.retry} />
    </Flex>
  );
}

async function attachFiles(
  { client, t, assertActive }: Pick<Props, "client" | "t" | "assertActive">,
  ticketId: string,
  submission: Parameters<NonNullable<KanbanRendererProps<Row>["onCreateRow"]>>[0],
) {
  // The ticket already exists. Retain the remaining files on failure without resubmitting the create.
  const remaining = new Set(submission.files);
  try {
    for (const file of remaining) {
      const data = await file.arrayBuffer();
      assertActive();
      const uploaded = await client.files.upload({
        name: file.name,
        mimeType: file.type || undefined,
        data,
        scope: { type: "resource", id: ticketId },
      });
      assertActive();
      if (!uploaded.hash) throw Error(t("reactTickets.upload", "The file could not be verified."));
      const attached = await client.commands["attach-file"]({
        ticketId,
        ref: { ...uploaded, hash: uploaded.hash },
      });
      if (!attached) throw Error(t("reactTickets.upload", "The file could not be verified."));
      remaining.delete(file);
      submission.onAttachmentSaved?.(file);
    }
  } catch (cause) {
    const error = new UnresolvedSubmissionError(
      {
        isRetained: () => remaining.size > 0,
        copyDraft: () =>
          navigator.clipboard.writeText(
            JSON.stringify({ ticket: ticketId, files: [...remaining].map((file) => file.name) }),
          ),
        dismiss: () => {},
        discard: () => {
          remaining.clear();
          submission.onDiscard?.();
        },
      },
      cause,
      t("reactTickets.partial", "Ticket created. Check its attachments before adding any files again."),
    );
    submission.onSettled?.(error);
    throw error;
  }
}

function useActions({ client, t, write, setError, assertActive }: Props) {
  const open = (target: NavigationTarget) => {
    assertActive();
    void client.navigation.open(resourceLinkTarget(target)).catch(setError);
  };
  const move = (ticketId: string, changes: Record<string, unknown>, order?: { beforeTicketId?: string }) =>
    write(ticketId, async () => {
      await client.commands["tickets.move"]({ ticketId, changes, order });
    });
  const actions: Pick<
    KanbanRendererProps<Row>,
    "onMove" | "onAttributeChange" | "onColumnAction" | "createRow" | "onCreateRow"
  > = {
    onMove: ({ rowId, attributes, order }) =>
      move(rowId, attributes, order ? { beforeTicketId: order.beforeRowId } : undefined),
    onAttributeChange: (id, key, value) => move(id, { [key]: value }),
    onColumnAction: (columnId, actionId) =>
      write("archive", async () => {
        await client.commands["ticket-column-action"]({ columnId, actionId });
      }),
    createRow: createTicketFormConfig(t),
    onCreateRow: (submission) =>
      write("create", async () => {
        const attributes = { ...submission.attributeValues };
        if (submission.columnAttributeId && !(submission.columnAttributeId in attributes))
          attributes[submission.columnAttributeId] = submission.columnId;
        const created = await client.commands["create-ticket"]({
          content: String(submission.values.content ?? ""),
          attributes,
        });
        submission.onAdmitted?.();
        await attachFiles({ client, t, assertActive }, created.id, submission);
        submission.onSettled?.();
        if (submission.openCreatedRow !== false && submission.canOpenCreatedRow?.() !== false) open(created.target);
        submission.onOpenSettled?.();
      }),
  };
  return { open, actions };
}

function TicketBoard(props: Props) {
  const { client, t, statusIds, storageKey, initial, viewsSource } = props;
  const { data, page, error, retry, parents } = useTicketWindow(client, storageKey, initial, statusIds);
  const { actions, open } = useActions(props);
  const [review, setReview] = useState(false);
  const [selected, select] = useState<string>();
  const [history, showHistory] = useState(false);
  const [drafts] = useState(() => new Map<string, ReviewDraft>());
  const detail = useRef<HTMLDivElement>(null);
  const current = data?.rows.find((row) => row.id === selected);
  useLayoutEffect(() => {
    if (selected && data && !current && !page.loading) select(undefined);
  }, [selected, current, data, page.loading]);
  const selectedId = current?.id;
  useLayoutEffect(() => {
    if (selectedId) detail.current?.focus();
  }, [selectedId]);
  const inspect = (id: string, resolved = false) => {
    showHistory(resolved);
    setReview(true);
    select(id);
  };
  const reviewTitle = t("reactTickets.review", "Review in place");
  const activate = (row: Row) => (review ? inspect(row.id) : open(row.target));
  return (
    <Flex h="full" minH="0" direction={{ base: "column", lg: "row" }}>
      <Box minW="0" minH="0" flex="1" position="relative">
        <PlannerReadError error={error ?? props.readError} retry={error ? retry : props.retry} />
        {props.error && (
          <Flex role="alert" gap="sm" p="sm">
            <Text>{props.error.message}</Text>
            <Button size="xs" onClick={() => props.setError(undefined)}>
              {t("reactTickets.dismiss", "Dismiss")}
            </Button>
          </Flex>
        )}
        {data && (
          <KanbanRenderer<Row>
            storageKey={storageKey}
            rows={data.rows}
            attributes={data.attributes.map((item) => attribute(item, t, open, inspect))}
            page={page}
            viewsSource={viewsSource}
            defaultSettings={initial.settings}
            defaultFilter={initial.filter}
            defaultSorts={initial.sorts}
            defaultActiveViewId={initial.id}
            selectedRowId={selected}
            onRowClick={activate}
            extensionLaneAvailable
            renderLane={parents.active ? () => <ParentLane lane={parents} t={t} /> : undefined}
            toolbarActions={
              <Button
                size="sm"
                aria-pressed={review}
                aria-label={reviewTitle}
                variant={review ? "solid" : "outline"}
                onClick={() => {
                  setReview(!review);
                  select(undefined);
                }}
              >
                {reviewTitle}
              </Button>
            }
            getBoardColumnConfig={(id) => {
              const column = data.boardColumnConfigs[id];
              return column
                ? {
                    ...column,
                    actions: column.actions?.map((item) => ({
                      ...item,
                      label: localizeTicketFormValue(item.label, t),
                    })),
                  }
                : {};
            }}
            getRowContextMenuActions={(row) => [
              { key: "open", label: t("reactTickets.open", "Open ticket"), onClick: () => open(row.target) },
              { key: "review", label: reviewTitle, onClick: () => inspect(row.id) },
            ]}
            emptyTitle={t("kanbanRenderers.tickets.emptyTitle", "No tickets yet")}
            {...actions}
          />
        )}
      </Box>
      {review && current && (
        <Box
          ref={detail}
          tabIndex={-1}
          aria-label={reviewTitle}
          borderInlineStartWidth="1px"
          w={{ base: "full", lg: "min(40%, 30rem)" }}
          h={{ base: "45%", lg: "full" }}
          minH="0"
        >
          <ReviewDrafts.Provider value={drafts}>
            <TicketRequests
              key={current.id}
              client={client}
              resource={current.resource}
              t={t}
              pendingOnly={!history}
              onAnswered={retry}
            />
          </ReviewDrafts.Provider>
        </Box>
      )}
    </Flex>
  );
}
export default defineReviewView(function ReactTickets(props) {
  const board = useTicketBoard(props.client);
  const { viewsSource, initial } = board;
  if (!viewsSource || !initial)
    return <PlannerReadError error={board.readError} dismissible={false} retry={board.retry} />;
  return <TicketBoard {...props} {...board} viewsSource={viewsSource} initial={initial} />;
});
