import { Box, Button, Flex, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea, Tooltip } from "@pstdio/ui";
import { ArrowLeft, ArrowRight, ExternalLink } from "lucide-react";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { Stamp } from "./activity";
import type { FeedbackDraft } from "./decision-form";
import { LivePreview } from "./live-preview";
import { RequestDetail } from "./request-detail";
import { ReviewDetail } from "./review-detail";
import { ReviewQueue } from "./review-queue";
import { type QueueItem, queueItems, reasons, reasonsOf } from "./status";
import type { Decision, RequestResponse, Review, ScreenshotProps, TicketRequest } from "./types";

export interface Problem {
  message: string;
  detail: string;
  retry: () => void;
}

interface Props {
  reviews: Review[];
  requests: TicketRequest[];
  problems?: Problem[];
  saving: boolean;
  Screenshot: ComponentType<ScreenshotProps>;
  onSave: (review: Review, decision: Decision) => Promise<void>;
  onAnswer: (request: TicketRequest, response: RequestResponse) => Promise<void>;
  onOpen?: (url: string) => void;
  onOpenTicket?: (request: TicketRequest) => void;
  onPreview?: (review: Review) => Promise<void>;
}

const selection = (item?: QueueItem, index = 0) => ({
  id: item?.id,
  version: item?.version,
  index,
  browse: item !== undefined && item.group !== "pending",
});

const ProblemRow = (props: Problem) => {
  const { message, detail, retry } = props;
  const [dismissed, setDismissed] = useState("");
  if (dismissed === detail) return null;
  return (
    <HStack gap="xs" px="md" py="xs" borderBottomWidth="1px" borderColor="border.subtle">
      <Text role="alert" color="fg.error" textStyle="label/S/regular" title={detail}>
        {message}
      </Text>
      <Button variant="ghost" size="xs" onClick={retry}>
        Retry
      </Button>
      <Button variant="ghost" size="xs" aria-label="Dismiss error" onClick={() => setDismissed(detail)}>
        ×
      </Button>
    </HStack>
  );
};

const Meta = (props: { item: QueueItem }) => {
  const { review, request } = props.item;
  return (
    <Text textStyle="label/S/regular" color="fg.muted" overflowWrap="anywhere">
      {review ? (
        `${reasonsOf(review)
          .map((reason) => reasons[reason].label)
          .join(", ")} · ${review.source}`
      ) : (
        <>
          {request.request.kind === "task" ? "Needs your action" : "Needs a decision"} · {request.ticket.title} ·{" "}
          <Stamp at={request.requestedAt} />
        </>
      )}
    </Text>
  );
};

export const Gallery = (props: Props) => {
  const { reviews, requests, problems = [], saving, Screenshot, onSave, onAnswer, onOpen, onPreview } = props;
  const { onOpenTicket } = props;
  const [drafts, setDrafts] = useState<Record<number, FeedbackDraft | null>>({});
  const items = queueItems(reviews, requests);
  const pending = items.filter((item) => item.group === "pending");
  const [selected, setSelected] = useState(() => selection(pending[0]));
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The host opens this view in a frame. Give arrow shortcuts a target on entry.
    if (document.activeElement === document.body && page.current?.checkVisibility()) {
      page.current.focus({ preventScroll: true });
    }
  }, []);
  const drafting = (item: QueueItem) => item.review && drafts[item.review.pr];
  const item =
    items.find((row) => row.id === selected.id && (selected.browse || row.group === "pending" || drafting(row))) ??
    pending[0];
  // Keep the open item stable when a background handoff changes queue order.
  if (item?.id !== selected.id || item?.version !== selected.version) setSelected(selection(item));
  const group = item ? items.filter((row) => row.group === item.group) : [];
  const position = item ? group.indexOf(item) : -1;
  const index = item?.version === selected.version ? selected.index : 0;
  const settle = async (write: Promise<void>) => {
    await write;
    if (item?.group !== "pending") return;
    setSelected(selection(pending[position + 1] ?? pending.find((row) => row.id !== item.id)));
  };
  const move = (delta: number) => {
    const next = group[position + delta];
    if (next && !saving) setSelected(selection(next));
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      // Folders in the queue use these keys to open and close.
      const owner =
        "[data-tree-list-focus-id][aria-expanded], [data-scope=select], input, textarea, [contenteditable=true]";
      if (event.target instanceof Element && event.target.closest(owner)) return;
      event.preventDefault();
      event.stopPropagation();
      move(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const navigation = (
    <HStack gap="xs">
      <Tooltip content="Previous review (←)">
        <IconButton
          aria-label="Previous review"
          aria-keyshortcuts="ArrowLeft"
          size="xs"
          variant="outline"
          disabled={saving || position <= 0}
          onClick={() => move(-1)}
        >
          <ArrowLeft />
        </IconButton>
      </Tooltip>
      <Tooltip content="Next review (→)">
        <IconButton
          aria-label="Next review"
          aria-keyshortcuts="ArrowRight"
          size="xs"
          variant="outline"
          disabled={saving || position === group.length - 1}
          onClick={() => move(1)}
        >
          <ArrowRight />
        </IconButton>
      </Tooltip>
    </HStack>
  );
  const { review, request } = item ?? {};
  return (
    <Stack ref={page} tabIndex={-1} gap="0" h="full">
      {problems.map((problem) => (
        <ProblemRow key={problem.message} {...problem} />
      ))}
      {!items.length ? (
        <EmptyState title="Nothing needs your review" />
      ) : (
        <Flex flex="1" minH="0" direction={{ base: "column", md: "row" }}>
          <ReviewQueue
            items={items}
            selected={item}
            disabled={saving}
            onSelect={(next) => setSelected(selection(next))}
          />
          {!item ? (
            <Box flex="1">
              <EmptyState title="All caught up" />
            </Box>
          ) : (
            <Stack flex="1" minW="0" minH="0" gap="0">
              <Flex
                gap="sm"
                px="md"
                py="sm"
                wrap={{ base: "wrap", md: "nowrap" }}
                align="center"
                borderBottomWidth="1px"
                borderColor="border.subtle"
              >
                <Stack flex={{ base: "1 0 100%", md: "1" }} minW="0" gap="2xs">
                  <Text as="h2" textStyle="heading/S" overflowWrap="anywhere">
                    {item.title}
                  </Text>
                  <Meta item={item} />
                </Stack>
                <HStack gap="xs" flexShrink={0}>
                  {review?.previewExpiresAt && onPreview && (
                    <LivePreview
                      key={review.previewExpiresAt}
                      expiresAt={review.previewExpiresAt}
                      onOpen={() => onPreview(review)}
                    />
                  )}
                  {review && onOpen && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => onOpen(`https://github.com/pufflyai/prompt-studio/pull/${review.pr}`)}
                    >
                      PR #{review.pr} <ExternalLink />
                    </Button>
                  )}
                  {request?.ticket.target && onOpenTicket && (
                    <Button size="xs" variant="outline" onClick={() => onOpenTicket(request)}>
                      Open {request.ticket.label}
                    </Button>
                  )}
                  {navigation}
                </HStack>
              </Flex>
              <ScrollArea key={item.id} flex="1" minH="0">
                {review && (
                  <ReviewDetail
                    review={review}
                    index={index}
                    onIndex={(next) => setSelected(selection(item, next))}
                    draft={drafts[review.pr]}
                    onDraftChange={(draft) => setDrafts((current) => ({ ...current, [review.pr]: draft }))}
                    saving={saving}
                    navigation={navigation}
                    Screenshot={Screenshot}
                    onSave={(decision) => settle(onSave(review, decision))}
                    onOpen={onOpen}
                  />
                )}
                {request && (
                  <RequestDetail
                    request={request}
                    saving={saving}
                    onAnswer={(response) => settle(onAnswer(request, response))}
                    onOpen={onOpen}
                  />
                )}
              </ScrollArea>
            </Stack>
          )}
        </Flex>
      )}
    </Stack>
  );
};
