import { Box, Button, HStack, IconButton, Spinner, Text } from "@chakra-ui/react";
import { Activity, LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { type MouseEvent, type ReactNode, useRef, useState } from "react";
import { type PlannerChange, rowKey, type ThreadRow, threadRows } from "./activity-feed";
import { Files } from "./activity-files";
import { CollapseIcon, ExpandIcon, MessageText } from "./activity-message";
import { ThreadResources } from "./activity-thread-resources";
import type { ActivityTurn, ActivityViewProps, ThreadView } from "./activity-view";
import { MessageComposer } from "./message-composer";
import { activityStatus, isTyping } from "./status";

/** A message the agent wrote during the run. */
export interface RunMessage {
  id: string;
  text: string;
  truncated?: boolean;
  createdAt?: number;
  /** Where the message was delivered. Activity posts show only here; Slack posts are mirrored with their channel. */
  sentTo?: { kind: "activity" } | { kind: "slack"; channel: string };
}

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
      {item.needsResolution && (
        <Button size="2xs" variant="ghost" onClick={() => onAction("open", item.id)}>
          {t("agents.reviewActivity", "Review task")}
        </Button>
      )}
    </HStack>
  );
}

const unsavedReply: NonNullable<ActivityTurn["answer"]> = { text: "", truncated: true };

function Message({
  row,
  view,
  root = false,
  divider = false,
}: {
  row: ThreadRow;
  view: ThreadView;
  root?: boolean;
  divider?: boolean;
}) {
  const { item, post, part } = row;
  const { name, t } = view;
  if (part === "status") return <RunStatus item={item} view={view} />;
  if (part === "header") return <Text>{name}</Text>;
  const answer = part === "answer" ? (item.answer ?? unsavedReply) : null;
  const message = post ?? answer;
  const at = part === "prompt" ? item.createdAt : (post?.createdAt ?? answer?.createdAt);
  const slack = post?.sentTo?.kind === "slack" ? post.sentTo.channel : undefined;
  const hasLinks = !!view.resources?.get(item.threadId)?.length;
  const place = (content: ReactNode, toggle?: ReactNode) => {
    if (root)
      return (
        <>
          {content}
          {/* Reach the edges of the card, past the padding of its body. Linked resources sit below the button. */}
          {toggle && (
            <Box mt="sm" mx="-md" mb={hasLinks ? "0" : "-md"}>
              {toggle}
            </Box>
          )}
        </>
      );
    return (
      <>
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
        {toggle}
      </>
    );
  };
  if (message)
    return (
      <MessageText message={message} part={answer ? "answer" : "opening"} turn={item} view={view}>
        {place}
      </MessageText>
    );
  return place(
    <>
      <LazyRichMessage key={item.markdown} defaultState={item.markdown} linkHandler={view.linkHandler} fullWidth />
      <Files files={item.attachments} runId={item.id} readImage={view.readImage} t={t} />
    </>,
  );
}

export function Thread({ turns, view }: { turns: ActivityTurn[]; view: ThreadView }) {
  const { t, onThread, onAction, onExpand } = view;
  const [first] = turns;
  const [expansion, setExpansion] = useState<boolean>();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const { rows, expanded, additionalCount } = threadRows(turns, expansion, view.focus, opened);
  const toggle = useRef<HTMLButtonElement>(null);
  const toggleMessages = (event: MouseEvent<HTMLButtonElement>) => {
    if (expanded) {
      // Collapsing folds the middle. An opened message that stays visible keeps its place from then on.
      const visible = new Set(threadRows(turns, false).rows.map(rowKey));
      setOpened(new Set([...opened].filter((key) => visible.has(key))));
    } else onExpand();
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
            key={rowKey(row)}
            row={row}
            view={{
              ...view,
              onExpand: () => {
                onExpand();
                setOpened((current) => new Set(current).add(rowKey(row)));
              },
            }}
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
