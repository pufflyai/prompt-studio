import { Box, HStack, Spinner, Text } from "@chakra-ui/react";
import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { formatElapsed } from "../utils/format-elapsed";
import type { ChatMessageRow } from "./chat-message-rows";
import { advanceChatUnreadMarker, ChatUnreadRowContext } from "./chat-unread-marker";
import type { SessionMessage } from "./message-types";
import { ChatViewportAtTailContext } from "./use-conversation-visibility";
import {
  advanceWorkingOutput,
  getLatestWorkingOutput,
  getTrailingToolActivity,
  getWorkingActivityLabel,
  ToolActivityContext,
} from "./working-activity";

export interface WorkingActivity {
  startedAt?: number;
  announce?: boolean;
}

export const getWorkingStatusProps = (activity?: WorkingActivity) => {
  if (activity?.announce === false) return { "aria-live": "off" as const };
  return activity ? { role: "status" } : undefined;
};

export const WorkingGlyph = () => <Spinner size="xs" color="fg.info" flexShrink="0" aria-hidden="true" />;

// A turn that ends almost at once would otherwise flash the indicator for a frame or two.
const MIN_VISIBLE_MS = 1500;

/** True while `active`, and for at least `minimum` ms after it first turned true. */
const useMinimumPresence = (active: boolean, minimum = MIN_VISIBLE_MS) => {
  const [visible, setVisible] = useState(active);
  const shownAt = useRef(0);

  useEffect(() => {
    if (active) {
      // Each activation gets its own minimum, including one that starts while the last one lingers.
      shownAt.current = Date.now();
      if (!visible) setVisible(true);
      return;
    }
    if (!visible) return;
    const remaining = minimum - (Date.now() - shownAt.current);
    const timer = setTimeout(
      () => {
        shownAt.current = 0;
        setVisible(false);
      },
      Math.max(0, remaining),
    );
    return () => clearTimeout(timer);
  }, [active, visible, minimum]);

  return active || visible;
};

export const WorkingElapsed = ({ startedAt }: WorkingActivity) => {
  const [mountedAt] = useState(Date.now);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <Text as="span" aria-hidden="true" color="fg.muted" flexShrink="0" fontVariantNumeric="tabular-nums">
      {formatElapsed((now - (startedAt ?? mountedAt)) / 1000)}
    </Text>
  );
};

interface WorkingIndicatorProps extends WorkingActivity {
  activity: string;
}

const WorkingIndicator = ({ startedAt, activity }: WorkingIndicatorProps) => (
  <HStack role="status" gap="xs" px="xs" py="2xs" flexShrink="0" textStyle="chat/body" color="fg.muted">
    <WorkingGlyph />
    <Text>{activity}</Text>
    <WorkingElapsed startedAt={startedAt} />
  </HStack>
);

interface ChatTurnActivityProps extends WorkingActivity {
  rows: ChatMessageRow[];
  messages: SessionMessage[];
  running: boolean;
  visible: boolean;
  children: ReactNode;
  ready: boolean;
  reading?: boolean;
  workspaceActivityHost: HTMLDivElement | null;
}

export const ChatTurnActivity = (props: ChatTurnActivityProps) => {
  const { rows, messages, running, children, startedAt, ready, reading = true, workspaceActivityHost } = props;
  const lingering = useMinimumPresence(props.visible);
  // Only an ended turn lingers; a question or approval that takes over a running turn hides it at once.
  const visible = props.visible || (lingering && !running);
  const atTail = useContext(ChatViewportAtTailContext);
  const { escapedFromLock } = useStickToBottomContext();
  const [unread, setUnread] = useState(() => advanceChatUnreadMarker({}, messages, rows, true));
  useLayoutEffect(() => {
    const caughtUp = !ready || (reading && atTail && !escapedFromLock);
    setUnread((previous) => advanceChatUnreadMarker(previous, messages, rows, caughtUp));
  }, [messages, rows, atTail, ready, reading, escapedFromLock]);
  const [observedStart, setObservedStart] = useState(Date.now);
  useEffect(() => {
    if (running) setObservedStart(Date.now());
  }, [running]);

  const [previousOutput, setPreviousOutput] = useState(() => advanceWorkingOutput(undefined, messages));
  const output = advanceWorkingOutput(previousOutput, messages, running ? startedAt : undefined);
  if (output !== previousOutput) setPreviousOutput(output);
  const latestOutput = visible ? getLatestWorkingOutput(messages, startedAt, output.updated) : undefined;
  const trailingTools = visible ? getTrailingToolActivity(rows, startedAt, latestOutput) : undefined;
  const elapsedStart = startedAt ?? observedStart;
  const workspaceHost = visible && ready && !atTail ? workspaceActivityHost : null;
  const activity =
    visible && (!trailingTools || workspaceHost) ? getWorkingActivityLabel(latestOutput, trailingTools) : undefined;
  const indicator = activity ? <WorkingIndicator startedAt={elapsedStart} activity={activity} /> : null;
  return (
    <ToolActivityContext
      value={trailingTools ? { rowKey: trailingTools.rowKey, startedAt: elapsedStart, announce: !workspaceHost } : null}
    >
      <ChatUnreadRowContext value={unread.newRowKey}>{children}</ChatUnreadRowContext>
      {!trailingTools && indicator && (
        <Box px="xs" data-chat-activity="" aria-hidden={Boolean(workspaceHost) || undefined}>
          {indicator}
        </Box>
      )}
      {workspaceHost && indicator
        ? createPortal(<Box data-workspace-chat-activity="">{indicator}</Box>, workspaceHost)
        : null}
    </ToolActivityContext>
  );
};
