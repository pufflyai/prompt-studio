import { Button, HStack, IconButton, Spinner, Text } from "@chakra-ui/react";
import { Activity, LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { Fragment } from "react";
import { Files } from "../../ui/activity-files";
import type { ActivityTurn } from "../../ui/activity-view";
import { MessageComposer } from "../../ui/message-composer";
import type { Translate } from "../../ui/shared";
import { activityStatus, isTyping } from "../../ui/status";
import type { ActivityViewProps } from "./activity-view";

/** A message the agent wrote during the run. */
export interface RunMessage {
  id: string;
  text: string;
  createdAt: number;
  /** Where the message was delivered. Activity posts show only here; Slack posts are mirrored with their channel. */
  sentTo?: { kind: "activity" } | { kind: "slack"; channel: string };
}

/**
 * PS-1553: a turn keeps the agent's first message (`opening`), any message it posted with
 * `pst pstdio.channels post` or `pst pstdio.agents activity post` while working (`posts`), and its final message (`answer`).
 */
export type MessageTurn = ActivityTurn & {
  opening?: RunMessage;
  posts?: RunMessage[];
};

const SendIcon = resolveIconComponent("send");

const ChangeIcon = resolveIconComponent("circle-dashed");
const SessionIcon = resolveIconComponent("message-circle");
const relative = new Intl.RelativeTimeFormat(undefined, {
  style: "narrow",
  numeric: "auto",
});
const periods = [
  ["year", 525600],
  ["month", 43200],
  ["day", 1440],
  ["hour", 60],
  ["minute", 1],
] as const;
function Stamp({ at }: { at: string | number }) {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  const [unit, span] = periods.find(([, length]) => minutes >= length) ?? ["second", 1];
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
      {relative.format(-Math.floor(minutes / span), unit)}
    </time>
  );
}

function Events({ turns, t }: { turns: MessageTurn[]; t: Translate }) {
  const actions = turns.flatMap((turn) => turn.actions);
  if (!actions.length) return null;
  return (
    <Activity.Timeline gap="xs">
      {actions.map((action) => (
        <Activity.Event
          key={action.id}
          icon={ChangeIcon && <ChangeIcon size="1.15em" />}
          iconColor="fg.muted"
          actor={{ name: t("agents.plannerActivity", "Planner") }}
          timestamp={<Stamp at={action.createdAt} />}
        >
          {action.summary}
        </Activity.Event>
      ))}
    </Activity.Timeline>
  );
}

function RunPost({ post, view, divider }: { post: RunMessage; view: ActivityViewProps; divider: boolean }) {
  const slack = post.sentTo?.kind === "slack" ? post.sentTo.channel : undefined;
  return (
    <Activity.Reply
      data-activity-item={post.id}
      data-activity-part="post"
      actor={{ name: view.name }}
      borderTopWidth={divider ? "1px" : "0"}
      borderColor="border.subtle"
      timestamp={<Stamp at={post.createdAt} />}
    >
      {slack && (
        <HStack gap="2xs" color="fg.muted" mb="2xs">
          {SendIcon && <SendIcon size="0.9em" />}
          <Text textStyle="label/XS/regular">
            {view.t("agents.sentToSlack", "Sent to Slack · {{channel}}").replace("{{channel}}", slack)}
          </Text>
        </HStack>
      )}
      <LazyRichMessage key={post.text} defaultState={post.text} linkHandler={view.linkHandler} fullWidth />
    </Activity.Reply>
  );
}

/** The opening message and posts, in the order the agent wrote them. The root may already show the opening. */
function RunPosts({
  item,
  view,
  divider,
  inRoot,
}: {
  item: MessageTurn;
  view: ActivityViewProps;
  divider?: boolean;
  inRoot?: boolean;
}) {
  const posts = [...(item.opening && !inRoot ? [item.opening] : []), ...(item.posts ?? [])].sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  return posts.map((post, index) => <RunPost key={post.id} post={post} view={view} divider={!!divider || index > 0} />);
}

function Response({
  item,
  view,
  divider,
  root,
  inRoot,
}: {
  item: MessageTurn;
  view: ActivityViewProps;
  divider?: boolean;
  root?: boolean;
  /** The thread's root already shows this turn's first message. */
  inRoot?: boolean;
}) {
  const { t, name, onAction } = view;
  const message = item.answer && (
    <>
      <LazyRichMessage
        key={item.answer.text}
        defaultState={item.answer.text}
        linkHandler={view.linkHandler}
        fullWidth
      />
      {item.answer.truncated && item.canOpen && (
        <Button size="2xs" type="button" variant="ghost" onClick={() => onAction("open", item.id)}>
          {t("agents.fullAnswer", "Read full answer ↗")}
        </Button>
      )}
    </>
  );
  // An automated run starts its thread with the opening message; the final message follows as a reply.
  if (root && item.opening) {
    return <LazyRichMessage defaultState={item.opening.text} linkHandler={view.linkHandler} fullWidth />;
  }
  if (root && message) return message;
  const posts = (item.opening && !inRoot ? 1 : 0) + (item.posts?.length ?? 0);
  // A run with one message shows it once: it is both the first and the last.
  const answer = !(inRoot && !item.opening) && item.answer;
  return (
    <>
      <RunPosts item={item} view={view} divider={divider} inRoot={inRoot} />
      {answer && (
        <Activity.Reply
          data-activity-item={item.id}
          data-activity-part="answer"
          actor={{ name }}
          borderTopWidth={divider || posts ? "1px" : "0"}
          borderColor="border.subtle"
          timestamp={answer.createdAt && <Stamp at={answer.createdAt} />}
        >
          {message}
        </Activity.Reply>
      )}
      {(!item.answer || item.status !== "completed") && (
        <HStack px="md" py="sm">
          <HStack role="status" gap="xs" color="fg.muted">
            {isTyping(item.status) && <Spinner size="sm" flexShrink="0" />}
            <Text textStyle="label/S/regular">{activityStatus(item.status, t, name)}</Text>
          </HStack>
          {!item.answer && item.isScheduled && item.status === "completed" && item.canOpen && (
            <Button size="2xs" type="button" variant="ghost" onClick={() => onAction("open", item.id)}>
              {t("agents.fullAnswer", "Read full answer ↗")}
            </Button>
          )}
          {item.needsResolution && (
            <Button size="2xs" variant="ghost" onClick={() => onAction("open", item.id)}>
              {t("agents.reviewActivity", "Review task")}
            </Button>
          )}
        </HStack>
      )}
    </>
  );
}

export function Thread({ turns, view }: { turns: MessageTurn[]; view: ActivityViewProps }) {
  const { t, onThread, onAction } = view;
  const [first, ...rest] = turns;
  const id = first.threadId;
  const canReply = view.enabled && turns.some((item) => item.canReply);
  const session = turns.find((item) => item.startsSession || (item.canOpen && !item.needsResolution));
  const openLabel = t("agents.sessionLink", "Open in Sessions");
  return (
    <>
      <Activity.Comment
        data-activity-item={first.id}
        data-activity-part={first.isAutomated ? "answer" : "prompt"}
        bg="bg.subtle"
        shadow="xs"
        actor={first.isAutomated ? { name: view.name } : first.actor}
        timestamp={<Stamp at={(first.isAutomated && first.answer?.createdAt) || first.createdAt} />}
        actions={
          session && (
            <Tooltip content={openLabel}>
              <IconButton
                type="button"
                size="xs"
                variant="ghost"
                color="fg.muted"
                aria-label={openLabel}
                onClick={() => onAction("open", session.id)}
              >
                {SessionIcon && <SessionIcon />}
              </IconButton>
            </Tooltip>
          )
        }
        composer={canReply && <MessageComposer view={view} threadId={id} />}
        replies={
          <>
            {(!first.isAutomated || first.opening || first.posts?.length) && (
              <Response item={first} view={view} inRoot={first.isAutomated} />
            )}
            {rest.map((item) => (
              <Fragment key={item.id}>
                {!item.isAutomated && (
                  <Activity.Reply
                    data-activity-item={item.id}
                    data-activity-part="prompt"
                    actor={item.actor}
                    timestamp={<Stamp at={item.createdAt} />}
                    borderTopWidth="1px"
                    borderColor="border.subtle"
                  >
                    <LazyRichMessage
                      key={item.id}
                      defaultState={item.markdown}
                      linkHandler={view.linkHandler}
                      fullWidth
                    />
                    <Files files={item.attachments} runId={item.id} readImage={view.readImage} t={t} />
                  </Activity.Reply>
                )}
                <Response item={item} view={view} divider />
              </Fragment>
            ))}
          </>
        }
      >
        {first.id !== id && !view.queryThread && (
          <Button size="xs" type="button" variant="ghost" color="fg.muted" onClick={() => onThread(id)}>
            {t("agents.earlier", "Earlier messages")}
          </Button>
        )}
        {first.isAutomated ? (
          <Response item={first} view={view} root />
        ) : (
          <>
            <LazyRichMessage key={first.id} defaultState={first.markdown} linkHandler={view.linkHandler} fullWidth />
            <Files files={first.attachments} runId={first.id} readImage={view.readImage} t={t} />
          </>
        )}
      </Activity.Comment>
      <Events turns={turns} t={t} />
    </>
  );
}
