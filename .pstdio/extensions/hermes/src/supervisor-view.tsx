import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { Activity, ScrollArea } from "@pstdio/ui";
import { type ReactNode, useEffect, useRef } from "react";
import hermesLogo from "../assets/hermes.svg" with { type: "text" };
import { type Message, projectActivity, type Thread } from "./shared";

interface SupervisorShellProps {
  threads: Thread[];
  active?: string;
  children: ReactNode;
  more?: ReactNode;
  select(id?: string): void;
}

export function SupervisorShell({ threads, active, children, more, select }: SupervisorShellProps) {
  return (
    <Flex h="full" minH="0" minW="0" bg="bg" color="fg" direction={{ base: "column", sm: "row" }}>
      <ScrollArea
        borderColor="border.subtle"
        borderInlineEndWidth={{ sm: "1px" }}
        borderBottomWidth={{ base: "1px", sm: "0" }}
        maxH={{ base: "35%", sm: "none" }}
        w={{ base: "full", sm: "14rem" }}
        flexShrink="0"
      >
        <Stack aria-label="Supervisor threads" gap="xs" p="sm">
          <Button size="sm" justifyContent="start" variant={active ? "outline" : "subtle"} onClick={() => select()}>
            New thread
          </Button>
          <Button
            size="sm"
            justifyContent="start"
            aria-current={active === projectActivity ? "true" : undefined}
            variant={active === projectActivity ? "subtle" : "ghost"}
            onClick={() => select(projectActivity)}
          >
            Project activity
          </Button>
          {threads.map((thread) => (
            <Button
              key={thread.id}
              size="sm"
              justifyContent="start"
              title={thread.title}
              variant={active === thread.id ? "subtle" : "ghost"}
              aria-current={active === thread.id ? "true" : undefined}
              onClick={() => select(thread.id)}
            >
              <Text truncate>{thread.title}</Text>
            </Button>
          ))}
          {more}
        </Stack>
      </ScrollArea>
      <Flex flex="1" minH="0" minW="0" direction="column">
        {children}
      </Flex>
    </Flex>
  );
}

const participant = { name: "You" };
const hermes = { name: "Hermes", avatarSrc: `data:image/svg+xml,${encodeURIComponent(hermesLogo)}` };
const formatTime = (time: string) => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function ThreadFeed({ messages }: { messages: Message[] }) {
  const parents = new Set(messages.filter(({ role }) => role === "user").map(({ id }) => id));
  const replies = new Map<string, Message[]>();
  const entries = messages.filter((message) => {
    if (!message.replyToId || !parents.has(message.replyToId)) return true;
    const group = replies.get(message.replyToId) ?? [];
    group.push(message);
    replies.set(message.replyToId, group);
    return false;
  });
  return (
    <Activity.Feed aria-label="Thread messages">
      {entries.map((message) => {
        if (message.role === "activity") {
          return (
            <Activity.Timeline key={message.id}>
              <Activity.Event
                actor={hermes}
                timestamp={formatTime(message.time)}
                role="article"
                aria-label="Hermes · Project update"
              >
                {message.text}
              </Activity.Event>
            </Activity.Timeline>
          );
        }
        const actor = message.role === "user" ? participant : hermes;
        return (
          <Activity.Comment
            key={message.id}
            actor={actor}
            aria-label={actor.name}
            timestamp={formatTime(message.time)}
            tone={message.role === "user" ? "sent" : "default"}
            replies={replies.get(message.id)?.map((reply) => (
              <Activity.Reply
                key={reply.id}
                actor={hermes}
                timestamp={formatTime(reply.time)}
                role="article"
                aria-label="Hermes"
              >
                {reply.text}
              </Activity.Reply>
            ))}
          >
            {message.text}
          </Activity.Comment>
        );
      })}
    </Activity.Feed>
  );
}

export function Transcript({
  messages,
  children,
  footer,
}: {
  messages: Message[];
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = viewport.current;
    if (!box || !content.current) return;
    const followLatest = () => {
      if (pinned.current) box.scrollTop = box.scrollHeight;
    };
    followLatest();
    const observer = new ResizeObserver(followLatest);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);
  return (
    <ScrollArea
      minH="0"
      flex="1"
      viewportRef={viewport}
      contentRef={content}
      viewportProps={{
        onScroll(event) {
          const box = event.currentTarget;
          pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
        },
      }}
    >
      <Activity.Root py="md" px="lg" maxW="48rem" mx="auto">
        {children}
        <ThreadFeed messages={messages} />
        {footer}
      </Activity.Root>
    </ScrollArea>
  );
}

interface ComposerProps {
  message: string;
  sending: boolean;
  ready: boolean;
  onChange(message: string): void;
  send(message: string): void;
}

export function Composer({ message, sending, ready, onChange, send }: ComposerProps) {
  return (
    <Box borderTopWidth="1px" borderColor="border.subtle" flexShrink="0" p="md" pe="3.5rem" pb="3.5rem">
      <Activity.Composer
        maxW="48rem"
        mx="auto"
        variant="compact"
        value={message}
        disabled={!ready || sending}
        onChange={onChange}
        onSubmit={send}
        placeholder="Message Hermes"
        submitLabel="Send"
      />
    </Box>
  );
}
