import { Button, HStack, IconButton, Spinner, Text } from "@chakra-ui/react";
import { Activity, LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { Fragment } from "react";
import { Files } from "./activity-files";
import type { ActivityTurn, ActivityViewProps } from "./activity-view";
import { MessageComposer } from "./message-composer";
import type { Translate } from "./shared";
import { activityStatus, isTyping } from "./status";

const ChangeIcon = resolveIconComponent("circle-dashed");
const SessionIcon = resolveIconComponent("message-circle");
const relative = new Intl.RelativeTimeFormat(undefined, { style: "narrow", numeric: "auto" });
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

function Events({ turns, t }: { turns: ActivityTurn[]; t: Translate }) {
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

function Response({
  item,
  view,
  divider,
  root,
}: {
  item: ActivityTurn;
  view: ActivityViewProps;
  divider?: boolean;
  root?: boolean;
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
  if (root && message) return message;
  return (
    <>
      {item.answer && (
        <Activity.Reply
          data-activity-item={item.id}
          data-activity-part="answer"
          actor={{ name }}
          borderTopWidth={divider ? "1px" : "0"}
          borderColor="border.subtle"
          timestamp={item.answer.createdAt && <Stamp at={item.answer.createdAt} />}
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

export function Thread({ turns, view }: { turns: ActivityTurn[]; view: ActivityViewProps }) {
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
            {!first.isAutomated && <Response item={first} view={view} />}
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
