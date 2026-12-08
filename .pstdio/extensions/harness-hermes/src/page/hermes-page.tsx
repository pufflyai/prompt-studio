import { Badge, Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea, SessionIndicator } from "@pstdio/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { HermesPageData, HermesSessionItem, HermesSessionSource } from "./types";

export type HermesTab = "activity" | "sessions";

export interface HermesPageProps {
  data: HermesPageData;
  /** The shared resource Activity view for the project's Hermes. */
  activity: ReactNode;
  initialTab?: HermesTab;
  openSession(sessionId: string): void;
}

const time = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });

const sourceLabel: Record<HermesSessionSource, string> = {
  "prompt-studio": "Prompt Studio",
  slack: "Slack",
  scheduled: "Scheduled check",
  event: "Project event",
  activity: "Activity",
  other: "Hermes",
};

/** One sentence on how Hermes is set up for this project. */
const statusLabel = (data: HermesPageData) => {
  const supervising = data.supervision?.enabled;
  const connected = data.slack?.state === "connected";
  const slack = data.slack?.configured ? `Slack ${connected ? "connected" : "offline"}` : "";
  if (!supervising) return slack ? `Not supervising · ${slack}` : "Not supervising";
  return slack ? `Supervising · ${slack}` : "Supervising";
};

const supervisingStatus = (data: HermesPageData) => (data.supervision?.enabled ? "completed" : undefined);

/** Hermes's state at a glance; opens its latest Prompt Studio session. */
const StatusButton = (props: { data: HermesPageData; openSession(sessionId: string): void }) => {
  const { data } = props;
  const running = data.sessions.some((session) => session.running);
  const latest = data.sessions.find((session) => session.sessionId)?.sessionId;
  return (
    <Button
      size="sm"
      variant="ghost"
      gap="xs"
      disabled={!latest}
      onClick={() => latest && props.openSession(latest)}
      data-testid="hermes-status"
    >
      <SessionIndicator status={running ? "in_progress" : supervisingStatus(data)} />
      {running ? "Hermes is working" : statusLabel(data)}
    </Button>
  );
};

const SessionRow = (props: { session: HermesSessionItem; openSession(sessionId: string): void }) => {
  const { session } = props;
  const openable = Boolean(session.sessionId);
  return (
    <HStack
      as={openable ? "button" : "div"}
      w="full"
      textAlign="left"
      gap="sm"
      px="sm"
      py="xs"
      borderRadius="md"
      cursor={openable ? "pointer" : "default"}
      _hover={openable ? { bg: "bg.muted" } : undefined}
      onClick={() => session.sessionId && props.openSession(session.sessionId)}
      data-testid="hermes-session"
    >
      <SessionIndicator status={session.running ? "in_progress" : "completed"} />
      <Stack gap="0" flex="1" minW="0">
        <Text textStyle="paragraph/S/regular" truncate>
          {session.title}
        </Text>
        <Text textStyle="label/XS" color="fg.muted">
          {sourceLabel[session.source]} · {time(session.updatedAt)}
        </Text>
      </Stack>
    </HStack>
  );
};

/** Stays at the bottom as content grows, unless the person scrolled up to read. */
const BottomPinned = (props: { children: ReactNode }) => {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    const box = viewport.current;
    const inner = content.current;
    if (!box || !inner) return;
    const toBottom = () => {
      if (pinned.current) box.scrollTop = box.scrollHeight;
    };
    toBottom();
    const observer = new ResizeObserver(toBottom);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  return (
    <Box
      ref={viewport}
      flex="1"
      minH="0"
      overflowY="auto"
      onScroll={(event) => {
        const box = event.currentTarget;
        pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
      }}
    >
      <Box ref={content}>{props.children}</Box>
    </Box>
  );
};

const Centered = (props: { children: ReactNode }) => (
  <Stack px="lg" py="md" gap="sm" w="full" maxW="56rem" mx="auto">
    {props.children}
  </Stack>
);

export const HermesPage = (props: HermesPageProps) => {
  const { data } = props;
  const [tab, setTab] = useState<HermesTab>(props.initialTab ?? "activity");
  const running = data.sessions.filter((session) => session.running).length;
  const tabs: Array<{ value: HermesTab; label: string; count?: number }> = [
    { value: "activity", label: "Activity" },
    { value: "sessions", label: "Sessions", count: running },
  ];
  return (
    <Stack h="full" minH="0" gap="0" bg="bg" color="fg" data-testid="hermes-page">
      <HStack
        flexShrink="0"
        px="lg"
        py="xs"
        gap="sm"
        justify="space-between"
        borderBottomWidth="1px"
        borderColor="border"
      >
        <HStack gap="2xs" role="tablist" aria-label="Hermes sections">
          {tabs.map((option) => (
            <Button
              key={option.value}
              size="sm"
              role="tab"
              aria-selected={tab === option.value}
              variant={tab === option.value ? "subtle" : "ghost"}
              onClick={() => setTab(option.value)}
            >
              {option.label}
              {option.count ? (
                <Badge size="xs" variant="subtle" borderRadius="full" aria-label={`${option.count} running`}>
                  {option.count}
                </Badge>
              ) : null}
            </Button>
          ))}
        </HStack>
        <StatusButton data={data} openSession={props.openSession} />
      </HStack>
      {tab === "activity" ? (
        <BottomPinned key="activity">
          <Centered>{props.activity}</Centered>
        </BottomPinned>
      ) : (
        <ScrollArea flex="1" minH="0">
          <Centered>
            {data.sessions.length ? (
              data.sessions.map((session) => (
                <SessionRow key={session.id} session={session} openSession={props.openSession} />
              ))
            ) : (
              <EmptyState
                title="No conversations yet"
                description="Sessions from Prompt Studio, Slack, scheduled checks and project events appear here."
              />
            )}
          </Centered>
        </ScrollArea>
      )}
    </Stack>
  );
};
