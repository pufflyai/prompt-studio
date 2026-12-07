/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { ActivityTime, Avatar, AvatarFallback, Button, Textarea } from "@pstdio/ui-core/components";
import { EventTimeline } from "@pstdio/ui-core/timeline";
import { Circle, GitBranch, Link, MessageSquare, MoreHorizontal } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { stack } from "../layout";
import { StatusLabel } from "./collection-layout";

type ActivityEvent = {
  offset: number;
  actor: string;
  action: string;
  Icon: typeof Circle;
  review?: boolean;
  link?: "results" | "checklist";
};

const minute = 60_000;
const day = 24 * 60 * minute;
const openingEvents: ActivityEvent[] = [
  { offset: 0, actor: "System Agent", action: "opened a review run", Icon: Circle },
  { offset: 4, actor: "Jordan Lee", action: "moved run to", Icon: GitBranch, review: true },
];
const closingEvents: ActivityEvent[] = [
  { offset: 12, actor: "System Agent", action: "attached", Icon: Link, link: "results" },
  { offset: 14, actor: "Jordan Lee", action: "linked the", Icon: Link, link: "checklist" },
  { offset: 16, actor: "Jordan Lee", action: "left a final comment", Icon: MessageSquare },
  { offset: 17, actor: "Jordan Lee", action: "updated labels", Icon: MoreHorizontal },
];
const references = {
  results: {
    title: "Validation results",
    description: "Theme contrast and keyboard checks passed in the Canvas preview.",
  },
  checklist: {
    title: "Release checklist",
    description: "Review the release note and confirm the remaining risks before publishing.",
  },
};
const referenceLink = css({
  color: "var(--ui-foreground)",
  textDecoration: "underline",
  textUnderlineOffset: "var(--pstdio-space-2xs)",
  "&:hover": { color: "var(--ui-primary)" },
});

const feed = css({
  display: "grid",
  gap: "var(--pstdio-space-md)",
  maxInlineSize: "var(--pstdio-content-width)",
  fontSize: "var(--pstdio-font-small)",
});
const feedHeader = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--pstdio-space-md)",
  minBlockSize: "var(--pstdio-control-height-lg)",
});
const author = css({ fontWeight: "var(--pstdio-font-medium)" });
const line = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "baseline",
  gap: "var(--pstdio-space-xs)",
  minInlineSize: 0,
  color: "var(--ui-muted-foreground)",
  "& > :first-child": { color: "var(--ui-foreground)" },
});
const comment = css({
  border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  borderRadius: "var(--ui-radius)",
});
const commentSection = css({
  padding: "var(--pstdio-space-md) var(--pstdio-space-lg) var(--pstdio-space-lg)",
  display: "grid",
  gap: "var(--pstdio-space-sm)",
});
const commentHeader = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--pstdio-space-sm)",
  color: "var(--ui-foreground)",
});
const commentText = css({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  lineHeight: "var(--pstdio-leading-content)",
});
const avatar = css({
  inlineSize: "var(--pstdio-control-height-compact)",
  blockSize: "var(--pstdio-control-height-compact)",

  fontSize: "var(--pstdio-font-caption)",
});
const divider = css({ borderBlockStart: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)" });

const Timeline = ({
  events,
  start,
  now,
  prefix,
}: {
  events: ActivityEvent[];
  start: number;
  now: number;
  prefix: string;
}) => (
  <EventTimeline
    label="Review events"
    now={now}
    events={events.map(({ offset, actor, action, Icon, review, link }) => ({
      id: String(offset),
      time: start + offset * minute,
      marker: Icon === Circle ? undefined : <Icon aria-hidden="true" data-pstdio-icon="small" />,
      title: (
        <div css={line}>
          <span css={author}>{actor}</span>
          <span>{action}</span>
          {link && (
            <a css={referenceLink} href={`#${prefix}-${link}`}>
              {references[link].title}
            </a>
          )}
          {review && <StatusLabel label="Review" tone="review" />}
        </div>
      ),
    }))}
  />
);

const ReviewComment = ({ time, now }: { time: number; now: number }) => {
  const [replying, setReplying] = useState(false);
  const [draft, setDraft] = useState("");
  const [replies, setReplies] = useState<{ id: number; time: number; body: string }[]>([]);
  const composerId = useId();
  return (
    <article css={comment} aria-label="Comment by Jordan Lee">
      <div css={commentSection}>
        <header css={commentHeader}>
          <Avatar aria-hidden="true" css={avatar}>
            <AvatarFallback>JL</AvatarFallback>
          </Avatar>
          <span css={author}>Jordan Lee</span>
          <ActivityTime time={time} now={now} />
          <Button
            className="pstdio-action-quiet"
            css={[{ marginInlineStart: "auto" }]}
            aria-expanded={replying}
            aria-controls={replying ? composerId : undefined}
            onClick={() => setReplying(!replying)}
          >
            Reply
          </Button>
        </header>
        <p css={commentText}>The summary is ready. Keep the risk note attached to the release checklist.</p>
      </div>
      <div aria-live="polite">
        {replies.map(({ id, time, body }) => (
          <div css={[commentSection, divider]} key={id}>
            <header css={commentHeader}>
              <Avatar aria-hidden="true" css={avatar}>
                <AvatarFallback>Y</AvatarFallback>
              </Avatar>
              <span css={author}>You</span>
              <ActivityTime time={time} now={now} />
            </header>
            <p css={commentText}>{body}</p>
          </div>
        ))}
      </div>
      {replying && (
        <form
          id={composerId}
          css={[commentSection, divider]}
          onSubmit={(event) => {
            event.preventDefault();
            const body = draft.trim();
            if (!body) return;
            setReplies((previous) => [...previous, { id: previous.length + 1, time: Date.now(), body }]);
            setDraft("");
            setReplying(false);
          }}
        >
          <Textarea
            aria-label="Reply text"
            rows={2}
            placeholder="Write a reply…"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <div css={{ display: "flex", gap: "var(--pstdio-space-xs)", justifyContent: "flex-end" }}>
            <Button className="pstdio-action-quiet" onClick={() => setReplying(false)}>
              Cancel
            </Button>
            <Button type="submit" className="pstdio-action-compact" data-variant="solid" disabled={!draft.trim()}>
              Post reply
            </Button>
          </div>
        </form>
      )}
    </article>
  );
};

export const ReviewActivityFeed = () => {
  const heading = useId();
  const [resolved, setResolved] = useState(false);
  const [start] = useState(() => Date.now() - 2 * day - 18 * minute);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), minute);
    return () => clearInterval(timer);
  }, []);

  return (
    <section aria-labelledby={heading} css={feed}>
      <header css={feedHeader}>
        <h2
          id={heading}
          css={{
            "&&": {
              fontSize: "var(--pstdio-font-small)",
              fontWeight: "var(--pstdio-font-medium)",
              marginInlineEnd: "auto",
            },
          }}
        >
          Review activity
        </h2>
        {resolved && (
          <span role="status">
            <StatusLabel label="Resolved" tone="success" />
          </span>
        )}
        <Button className="pstdio-action-compact" onClick={() => setResolved(!resolved)}>
          {resolved ? "Reopen" : "Resolve"}
        </Button>
      </header>
      <Timeline events={openingEvents} start={start} now={now} prefix={heading} />
      <ReviewComment time={start + 8 * minute} now={now} />
      <Timeline events={closingEvents} start={start} now={now} prefix={heading} />
      <section css={stack} aria-label="Linked resources">
        {Object.entries(references).map(([id, { title, description }]) => (
          <section id={`${heading}-${id}`} key={id} tabIndex={-1}>
            <h3>{title}</h3>
            <p>{description}</p>
          </section>
        ))}
      </section>
    </section>
  );
};
