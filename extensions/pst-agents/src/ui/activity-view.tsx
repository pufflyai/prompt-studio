import { Box, Button, IconButton, Stack, Switch, Text } from "@chakra-ui/react";
import { Activity, EmptyState, resolveIconComponent, ScrollArea, Tooltip } from "@pstdio/ui";
import type { ChatLinkHandler } from "@pstdio/ui/chat-ui";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { LinkedResource } from "../activity-resources";
import { activityFeed, type PlannerChange } from "./activity-feed";
import type { ActivityFile, ReadImage } from "./activity-files";
import type { ActivitySource } from "./activity-links";
import type { MessagePart } from "./activity-message";
import { Events, type RunMessage, Thread } from "./activity-thread";
import { MessageComposer } from "./message-composer";
import { ErrorMessage, LoadingIndicator, type Translate } from "./shared";
import { type UpcomingAction, UpcomingActions } from "./upcoming-actions";
export interface ActivityTurn {
  id: string;
  threadId: string;
  /** When the thread started, even if its first message is not loaded. */
  threadCreatedAt: string;
  actor: { name: string };
  isAutomated?: boolean;
  isScheduled?: boolean;
  createdAt: string;
  markdown: string;
  attachments?: ActivityFile[];
  status: string;
  /** Set while this device is sending the message. */
  sendKey?: string;
  /** Why the message could not be sent. */
  unsent?: string;
  /** The unsent message can return to its field. */
  canEdit?: boolean;
  opening?: RunMessage;
  posts?: RunMessage[];
  answer: { text: string; createdAt?: number; truncated: boolean } | null;
  actions: PlannerChange[];
  startsSession: boolean;
  canReply: boolean;
  canOpen: boolean;
  needsResolution: boolean;
}

export interface ActivityViewProps {
  t: Translate;
  enabled: boolean;
  busy?: boolean;
  refreshing?: boolean;
  loading?: boolean;
  error?: string;
  /** The message sent last. Activity scrolls to it when it is at the end of the list. */
  sentKey?: string;
  onRetrySend?(sendKey: string): void;
  /** Returns an unsent message to its field. */
  onEditSend?(sendKey: string): void;
  name: string;
  drafts: Record<string, string>;
  /** The field that just received an unsent message to edit, and takes focus. */
  editing?: string;
  files: Record<string, File[]>;
  readImage?: ReadImage;
  onFiles(files: File[], threadId?: string): void;
  queryThread?: string;
  upcoming: UpcomingAction[];
  items: ActivityTurn[];
  sessionActions?: PlannerChange[];
  /** Linked resources by thread ID. */
  resources?: ReadonlyMap<string, LinkedResource[]>;
  onResource?(resource: LinkedResource): void;
  end?: ReactNode;
  onDraft(value: string, threadId?: string): void;
  onSubmit(value: string, threadId?: string): void;
  onCancelUpcoming(action: UpcomingAction): void;
  onThread(id?: string): void;
  onToggle(enabled: boolean): void;
  onAction(actionId: "open", itemId: string): void;
  onRetry?(): void;
  /** Reads the whole text of a message that Activity shows shortened, or null if there is none. */
  readMessage?(turnId: string, part: MessagePart): Promise<string | null>;
  /** Opens Prompt Studio links in messages through the host. */
  linkHandler?: ChatLinkHandler;
  /** Scroll to this message part once it renders, for example after Back from a followed link. */
  focus?: ActivitySource;
}

export interface ThreadView extends ActivityViewProps {
  /** Expanded content grows below the reader, so the list stops following its end. */
  onExpand(): void;
}

const Down = resolveIconComponent("arrow-down");
function remaining(node: HTMLDivElement) {
  return node.scrollHeight - node.clientHeight - node.scrollTop;
}

interface SentMessage {
  id: string;
  isNew: boolean;
  endsFeed: boolean;
  hasNewChange: boolean;
  footerHeight: number;
}

/** Keeps a sent message in view. Returns whether the list still follows its end. */
function keepSentInView(node: HTMLDivElement, sent: SentMessage, follows: boolean) {
  const { id, isNew, endsFeed, hasNewChange, footerHeight } = sent;
  if (isNew && endsFeed) return true;
  const message = node.querySelector(`[data-activity-item="${CSS.escape(id)}"][data-activity-part="prompt"]`);
  if (!message) return follows;
  const view = node.getBoundingClientRect();
  const { top, bottom } = message.getBoundingClientRect();
  const end = view.bottom - footerHeight;
  if (isNew && (top < view.top || bottom > end)) {
    node.scrollTop += top - view.top - 16;
    return false;
  }
  // Changes that load below a message the reader sees must not scroll it away.
  return follows && !(hasNewChange && !isNew && bottom > view.top && top < end);
}

export function ActivityView(props: ActivityViewProps) {
  const { t, enabled, busy, loading, error, items, queryThread, end, onThread, onToggle, onRetry, upcoming } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const followsTail = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const lastThread = useRef(queryThread);
  const lastSeen = useRef<string | undefined>(undefined);
  const lastSent = useRef<string | undefined>(undefined);
  const lastCount = useRef(0);
  const lastTop = useRef(0);
  const focus = useRef(props.focus);
  const feed = activityFeed(items, props.sessionActions, !!queryThread);
  const sent = props.sentKey ? items.find((item) => item.sendKey === props.sentKey) : undefined;
  const sentKey = sent?.sendKey;
  const sentId = sent?.id;
  const last = feed.at(-1);
  // A reply can go to an earlier thread, and Planner changes can follow the last one.
  const endsFeed = !!sent && !!last && "turns" in last && last.turns.includes(sent);
  const changeCount = last && "actions" in last ? last.actions.length : 0;
  useLayoutEffect(() => {
    if (lastThread.current !== queryThread) {
      lastThread.current = queryThread;
      followsTail.current = true;
      lastSent.current = undefined;
    }
    const node = viewport.current;
    const body = content.current;
    if (loading || !node || !body) return;
    const isNew = !!sentKey && sentKey !== lastSeen.current;
    // The ID of a message can change while it is sent.
    if (sentId && (isNew || lastSent.current)) lastSent.current = sentId;
    if (lastSent.current) {
      const message = {
        id: lastSent.current,
        isNew,
        endsFeed,
        hasNewChange: changeCount > lastCount.current,
        footerHeight: footer.current?.offsetHeight ?? 0,
      };
      followsTail.current = keepSentInView(node, message, followsTail.current);
    }
    lastSeen.current = sentKey ?? lastSeen.current;
    lastCount.current = changeCount;
    const follow = () => {
      if (!node.clientHeight) return;
      setFooterHeight(footer.current?.offsetHeight ?? 0);
      // A prompt and its answer share the turn ID, and an answer can load later: wait for the exact part.
      const focused =
        focus.current &&
        body.querySelector(
          `[data-activity-item="${CSS.escape(focus.current.id)}"][data-activity-part="${CSS.escape(focus.current.part)}"]`,
        );
      if (focused) {
        focus.current = undefined;
        followsTail.current = false;
        // Scroll only the Activity list; scrollIntoView would also move the host page.
        node.scrollTop += focused.getBoundingClientRect().top - node.getBoundingClientRect().top - 16;
      }
      if (followsTail.current) node.scrollTop = node.scrollHeight;
      lastTop.current = node.scrollTop;
      setShowJump(remaining(node) > 80);
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(node);
    if (footer.current) observer.observe(footer.current);
    observer.observe(body);
    return () => observer.disconnect();
  }, [queryThread, loading, sentKey, sentId, endsFeed, changeCount]);
  const view = {
    ...props,
    onExpand: () => {
      followsTail.current = false;
    },
  };
  const jump = t("agents.jumpLatest", "Scroll to latest");
  return (
    <Activity.Root h="100dvh" minH="0" gap="0" position="relative">
      {queryThread && (
        <Button size="sm" m="sm" alignSelf="start" type="button" variant="ghost" onClick={() => onThread()}>
          {t("agents.allActivity", "← All activity")}
        </Button>
      )}
      <ScrollArea
        flex="1"
        minH="0"
        viewportRef={viewport}
        contentRef={content}
        viewportProps={{
          "aria-label": t("agents.activity", "Activity"),
          onScroll: (event) => {
            const node = event.currentTarget;
            const distance = remaining(node);
            const follows = distance < 32;
            // A reader who scrolls down to the end follows it again, even if their reply is still in view.
            if (follows && !followsTail.current && node.scrollTop > lastTop.current) lastSent.current = undefined;
            followsTail.current = follows;
            lastTop.current = node.scrollTop;
            setShowJump(distance > 80);
          },
        }}
      >
        <Stack width="full" maxW="3xl" px="md" py="md" mx="auto" gap="md">
          <Box>
            {end}
            <Activity.Feed gap="md" aria-busy={loading}>
              {loading && <LoadingIndicator t={t} />}
              {feed.map((row) =>
                "turns" in row ? (
                  <Thread key={row.turns[0].threadId} turns={row.turns} view={view} />
                ) : (
                  <Events key={`events-${row.actions[0].id}`} actions={row.actions} view={props} />
                ),
              )}
              {!loading && !feed.length && !error && (
                <EmptyState
                  title={t("agents.emptyActivity", "No activity yet")}
                  description={
                    enabled
                      ? t("agents.startTask", "Message Supervisor to start a thread.")
                      : t("agents.supervisorOff", "Supervisor is off.")
                  }
                />
              )}
              {!queryThread && enabled && (
                <UpcomingActions actions={upcoming} t={t} busy={busy} onCancel={props.onCancelUpcoming} />
              )}
            </Activity.Feed>
          </Box>
          <ErrorMessage error={error} onRetry={onRetry} t={t} />
          <Stack ref={footer} position="sticky" bottom="0" bg="bg" zIndex="1" py="xs" gap="sm">
            {!queryThread && enabled && <MessageComposer view={props} />}
            <Switch.Root
              alignSelf="start"
              size="sm"
              checked={enabled}
              disabled={busy || props.refreshing}
              onCheckedChange={({ checked }) => onToggle(checked)}
            >
              <Switch.HiddenInput aria-label={t("agents.agentOn", "Supervisor on")} />
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Switch.Label>
                <Text as="span" textStyle="label/XS/regular" color="fg.muted">
                  {t("agents.title", "Supervisor")} · {enabled ? t("agents.on", "On") : t("agents.off", "Off")}
                </Text>
              </Switch.Label>
            </Switch.Root>
          </Stack>
        </Stack>
      </ScrollArea>
      {showJump && (
        <Box position="absolute" bottom={`calc(${footerHeight}px + {spacing.md})`} alignSelf="center" zIndex="2">
          <Tooltip content={jump}>
            <IconButton
              type="button"
              size="sm"
              aria-label={jump}
              variant="outline"
              bg="bg"
              shadow="sm"
              rounded="full"
              onClick={() => {
                followsTail.current = true;
                lastSent.current = undefined;
                const node = viewport.current;
                if (node) node.scrollTop = node.scrollHeight;
              }}
            >
              {Down && <Down />}
            </IconButton>
          </Tooltip>
        </Box>
      )}
    </Activity.Root>
  );
}
