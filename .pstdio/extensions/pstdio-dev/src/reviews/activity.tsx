import { Box, Stack, Text } from "@chakra-ui/react";
import { Activity, LazyRichMessage } from "@pstdio/ui";
import type { ChatLinkHandler } from "@pstdio/ui/chat-ui";
import type { ReviewEvent } from "./types";

const agent = { name: "Agent" };
const reviewer = { name: "Reviewer" };

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });
const periods = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
] as const;

export const Stamp = (props: { at?: string }) => {
  const date = new Date(props.at ?? "");
  if (!Number.isFinite(date.getTime())) return null;
  const seconds = Math.max(0, (Date.now() - date.getTime()) / 1000);
  const [unit, length] = periods.find(([, size]) => seconds >= size) ?? [];
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
      {unit && length ? relative.format(-Math.floor(seconds / length), unit) : "just now"}
    </time>
  );
};

// Shows web links with a globe. Opening them is left to Markdown below.
const linkHandler: ChatLinkHandler = { resolveHref: () => null, resolveIcon: async () => null, open: () => {} };

/** Markdown from an agent. This view is sandboxed, so the host opens its web links. */
export const Markdown = (props: { text: string; onOpen?: (url: string) => void }) => {
  const { text, onOpen } = props;
  return (
    <Box
      onClickCapture={(event) => {
        const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href^=http]");
        if (!link) return;
        event.preventDefault();
        event.stopPropagation();
        onOpen?.(link.href);
      }}
    >
      {/* The message only reads its first text. */}
      <LazyRichMessage key={text} defaultState={text} linkHandler={linkHandler} fullWidth />
    </Box>
  );
};

const plain = {
  submitted: { actor: agent, text: "submitted this for review" },
  updated: { actor: agent, text: "updated this for review" },
  approved: { actor: reviewer, text: "approved this" },
  implemented: { actor: agent, text: "marked this implemented" },
};

const ReviewEventRow = (props: { event: ReviewEvent; onOpen?: (url: string) => void }) => {
  const { event, onOpen } = props;
  const timestamp = <Stamp at={event.at} />;
  let body: string | undefined;
  if (event.kind === "submitted" || event.kind === "updated") body = event.changes;
  if (event.kind === "rejected" || event.kind === "changes-requested") {
    return (
      <Activity.Comment actor={reviewer} timestamp={timestamp} tone="sent">
        <Stack gap="xs">
          <Text textStyle="label/S/medium">{event.kind === "rejected" ? "Rejected" : "Changes requested"}</Text>
          <Markdown text={event.comment} onOpen={onOpen} />
        </Stack>
      </Activity.Comment>
    );
  }
  const { actor, text } = plain[event.kind];
  if (body)
    return (
      <Activity.Comment actor={actor} timestamp={timestamp}>
        <Stack gap="xs">
          <Text textStyle="label/S/medium">{event.kind === "updated" ? "Updated" : "Submitted"}</Text>
          <Markdown text={body} onOpen={onOpen} />
        </Stack>
      </Activity.Comment>
    );
  return (
    <Activity.Timeline>
      <Activity.Event actor={actor} timestamp={event.at && timestamp}>
        {text}
      </Activity.Event>
    </Activity.Timeline>
  );
};

export const ReviewActivity = (props: { events: ReviewEvent[]; onOpen?: (url: string) => void }) => {
  const { events, onOpen } = props;
  return (
    <Activity.Root as="section" aria-label="Activity" borderTopWidth="1px" borderColor="border.subtle" pt="md">
      <Activity.Header />
      <Activity.Feed>
        {events.map((event, i) => (
          <ReviewEventRow key={`${event.source}-${event.kind}-${events.length - i}`} event={event} onOpen={onOpen} />
        ))}
      </Activity.Feed>
    </Activity.Root>
  );
};
