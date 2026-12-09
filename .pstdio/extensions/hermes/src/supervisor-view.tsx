import { Box, Button, Flex, HStack, Stack, Text, Textarea } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { type ReactNode, useEffect, useRef } from "react";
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

const speaker = { user: "You", hermes: "Hermes", activity: "Hermes · Project update" };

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
      <Stack py="md" px="lg" gap="md" maxW="48rem" mx="auto" aria-label="Thread messages">
        {children}
        {messages.map((message) => (
          <Stack key={message.id} gap="2xs" as="article" aria-label={speaker[message.role]}>
            <HStack gap="sm" flexWrap="wrap">
              <Text textStyle="label/M">{speaker[message.role]}</Text>
              <Text as="time" color="fg.muted" textStyle="label/XS">
                {new Date(message.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </Text>
            </HStack>
            <Text textStyle="paragraph/M/regular" whiteSpace="pre-wrap" overflowWrap="anywhere">
              {message.text}
            </Text>
          </Stack>
        ))}
        {footer}
      </Stack>
    </ScrollArea>
  );
}

interface ComposerProps {
  message: string;
  sending: boolean;
  ready: boolean;
  onChange(message: string): void;
  send(): void;
}

export function Composer({ message, sending, ready, onChange, send }: ComposerProps) {
  return (
    <Box borderTopWidth="1px" borderColor="border.subtle" flexShrink="0" p="md" pb="3rem">
      <Flex align="end" gap="sm" maxW="48rem" mx="auto">
        <Textarea
          value={message}
          rows={2}
          maxLength={6000}
          disabled={sending}
          size="sm"
          placeholder="Message Hermes"
          aria-label="Message Hermes"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            if (ready && !sending && message.trim()) send();
          }}
        />
        <Button size="sm" alignSelf="start" disabled={!ready || !message.trim()} loading={sending} onClick={send}>
          Send
        </Button>
      </Flex>
    </Box>
  );
}
