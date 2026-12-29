import { Button, HStack, IconButton, Spinner, Text } from "@chakra-ui/react";
import { Activity, LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { type MouseEvent, useRef, useState } from "react";
import { type PlannerChange, type ThreadRow, threadRows } from "./activity-feed";
import { Files } from "./activity-files";
import { ThreadResources } from "./activity-thread-resources";
import type { ActivityTurn, ActivityViewProps } from "./activity-view";
import { MessageComposer } from "./message-composer";
import { activityStatus, isTyping } from "./status";

/** A message the agent wrote during the run. */
export interface RunMessage {
  id: string;
  text: string;
  createdAt?: number;
  /** Where the message was delivered. Activity posts show only here; Slack posts are mirrored with their channel. */
  sentTo?: { kind: "activity" } | { kind: "slack"; channel: string };
}

const SendIcon = resolveIconComponent("send");

const ChangeIcon = resolveIconComponent("circle-dashed");
const SessionIcon = resolveIconComponent("message-circle");
const ExpandIcon = resolveIconComponent("chevrons-up-down");
const CollapseIcon = resolveIconComponent("chevrons-down-up");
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

export function Events({ actions, view }: { actions: PlannerChange[]; view: ActivityViewProps }) {
  const { t, linkHandler } = view;
  return (
    <Activity.Timeline gap="0">
      {actions.map((action) => (
        <Activity.Event
          key={action.id}
          icon={ChangeIcon && <ChangeIcon size="1.15em" />}
          iconColor="fg.muted"
          actor={{ name: t("agents.plannerActivity", "Planner") }}
          timestamp={<Stamp at={action.createdAt} />}
        >
          {action.href && linkHandler ? (
            <Button
              variant="plain"
              size="2xs"
              p="0"
              h="auto"
              whiteSpace="normal"
              textAlign="start"
              onClick={() => linkHandler.open({ source: action.href!, origin: "markdown" })}
            >
              {action.summary}
            </Button>
          ) : (
            action.summary
          )}
        </Activity.Event>
      ))}
    </Activity.Timeline>
  );
}

function RunStatus({ item, view }: { item: ActivityTurn; view: ActivityViewProps }) {
  const { t, name, enabled, onAction, onRetrySend, onEditSend } = view;
  const { sendKey, unsent } = item;
  if (sendKey && unsent)
    return (
      <HStack px="md" py="sm" gap="sm" flexWrap="wrap">
        <Text role="alert" textStyle="label/S/regular" color="fg.error">
          {t("agents.notSent", "Not sent. {{reason}}", { reason: unsent })}
        </Text>
        <HStack gap="2xs">
          <Button size="2xs" variant="ghost" disabled={!enabled} onClick={() => onRetrySend?.(sendKey)}>
            {t("agents.retry", "Retry")}
          </Button>
          {item.canEdit && (
            <Button size="2xs" variant="ghost" disabled={!enabled} onClick={() => onEditSend?.(sendKey)}>
              {t("agents.editMessage", "Edit")}
            </Button>
          )}
        </HStack>
      </HStack>
    );
  return (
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
  );
}

function Message({
  row,
  view,
  root = false,
  divider = false,
}: {
  row: ThreadRow;
  view: ActivityViewProps;
  root?: boolean;
  divider?: boolean;
}) {
  const { item, post, part } = row;
  const { t, name, onAction } = view;
  if (part === "status") return <RunStatus item={item} view={view} />;
  if (part === "header") return <Text>{name}</Text>;
  const answer = part === "answer" ? item.answer : null;
  const text = post?.text ?? answer?.text ?? item.markdown;
  const content = (
    <>
      <LazyRichMessage key={text} defaultState={text} linkHandler={view.linkHandler} fullWidth />
      {part === "prompt" && <Files files={item.attachments} runId={item.id} readImage={view.readImage} t={t} />}
      {answer?.truncated && item.canOpen && (
        <Button size="2xs" type="button" variant="ghost" onClick={() => onAction("open", item.id)}>
          {t("agents.fullAnswer", "Read full answer ↗")}
        </Button>
      )}
    </>
  );
  if (root) return content;
  const at = part === "prompt" ? item.createdAt : (post?.createdAt ?? answer?.createdAt);
  const slack = post?.sentTo?.kind === "slack" ? post.sentTo.channel : undefined;
  return (
    <Activity.Reply
      data-activity-item={item.id}
      data-activity-part={part}
      actor={part === "prompt" ? item.actor : { name }}
      borderTopWidth={divider ? "1px" : "0"}
      borderColor="border.subtle"
      timestamp={at && <Stamp at={at} />}
    >
      {slack && (
        <HStack gap="2xs" color="fg.muted" mb="2xs">
          {SendIcon && <SendIcon size="0.9em" />}
          <Text textStyle="label/XS/regular">
            {view.t("agents.sentToSlack", "Sent to Slack · {{channel}}").replace("{{channel}}", slack)}
          </Text>
        </HStack>
      )}
      {content}
    </Activity.Reply>
  );
}

interface ThreadProps {
  turns: ActivityTurn[];
  view: ActivityViewProps;
  onExpand(): void;
}

export function Thread(props: ThreadProps) {
  const { turns, view, onExpand } = props;
  const { t, onThread, onAction } = view;
  const [first] = turns;
  const [expansion, setExpansion] = useState<boolean>();
  const { rows, expanded, additionalCount } = threadRows(turns, expansion, view.focus);
  const toggle = useRef<HTMLButtonElement>(null);
  const toggleMessages = (event: MouseEvent<HTMLButtonElement>) => {
    if (!expanded) onExpand();
    setExpansion(!expanded);
    // The control moves between the replies and the header. Keep keyboard focus on it.
    if (event.detail === 0) requestAnimationFrame(() => toggle.current?.focus());
  };
  const header = first.isAutomated && !first.opening && first.posts?.length;
  const root = header ? { item: first, part: "header" } : rows[0];
  const replies = header ? rows : rows.slice(1);
  const id = first.threadId;
  const canReply = view.enabled && turns.some((item) => item.canReply);
  const session = turns.find((item) => item.startsSession || (item.canOpen && !item.needsResolution));
  const openLabel = t("agents.sessionLink", "Open in Sessions");
  const collapseLabel = t("agents.collapseMessages", "Collapse messages");
  return (
    <Activity.Comment
      data-activity-item={first.id}
      data-activity-part={root.part}
      bg="bg.subtle"
      shadow="xs"
      actor={first.isAutomated ? { name: view.name } : first.actor}
      timestamp={
        <Stamp at={(first.isAutomated && (first.opening?.createdAt ?? first.answer?.createdAt)) || first.createdAt} />
      }
      actions={
        <HStack gap="2xs">
          {expanded && (
            <Tooltip content={collapseLabel}>
              <IconButton
                ref={toggle}
                type="button"
                size="xs"
                variant="ghost"
                color="fg.muted"
                aria-label={collapseLabel}
                aria-expanded={true}
                onClick={toggleMessages}
              >
                {CollapseIcon && <CollapseIcon />}
              </IconButton>
            </Tooltip>
          )}
          {session && (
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
          )}
        </HStack>
      }
      resources={<ThreadResources view={view} threadId={id} />}
      composer={canReply && <MessageComposer view={view} threadId={id} />}
      replies={replies.map((row, index) =>
        row.part === "expand" ? (
          <Button
            key="expand"
            ref={toggle}
            size="xs"
            width="full"
            variant="ghost"
            type="button"
            aria-expanded={false}
            data-activity-expand=""
            onClick={toggleMessages}
          >
            {ExpandIcon && <ExpandIcon />}
            {t("agents.additionalMessages", "Show {{count}} additional messages", { count: additionalCount })}
          </Button>
        ) : (
          <Message
            key={JSON.stringify([row.item.id, row.part])}
            row={row}
            view={view}
            divider={index > 0 || row.item !== first}
          />
        ),
      )}
    >
      {first.id !== id && !view.queryThread && (
        <Button size="xs" type="button" variant="ghost" color="fg.muted" onClick={() => onThread(id)}>
          {t("agents.earlier", "Earlier messages")}
        </Button>
      )}
      <Message row={root} view={view} root />
    </Activity.Comment>
  );
}
