import { Badge, Box, Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { useEffect } from "react";
import { initials, useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { pigeonReader } from "../pigeon-refs";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { Composer } from "./pigeon-composer";
import { PigeonInboxRow } from "./pigeon-inbox-row";
import { pigeonMessages, togglePigeonStar, visiblePigeonMessages } from "./pigeon-messages";
import { pigeonStore } from "./pigeon-state";

export const Inbox = (props: { input: ExampleViewInput }) => {
  const selectedId = usePageSelection(props.input.host);
  const state = useExampleStore(pigeonStore);
  const select = async (id: string) => {
    await props.input.host.page.updateParams({ selection: id });
    await props.input.host.navigate({ kind: "panel", panel: pigeonReader });
  };
  const threads = visiblePigeonMessages(state);
  return (
    <Stack h="full" position="relative" overflow="hidden" gap="0" bg="bg">
      <HStack px="lg" py="md" justify="space-between" borderBottomWidth="1px" borderColor="border.subtle">
        <Stack gap="0">
          <Text textStyle="heading/M/semibold">{state.folder}</Text>
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            {threads.length} conversations
          </Text>
        </Stack>
      </HStack>
      <Composer host={props.input.host} />
      <ScrollArea flex="1" minH="0">
        <Stack gap="0" role="list" aria-label="Mail conversations">
          {threads.map((thread) => (
            <PigeonInboxRow
              key={thread.id}
              thread={thread}
              selected={selectedId === thread.id}
              onOpen={() => select(thread.id)}
            />
          ))}
          {threads.length === 0 ? (
            <Stack align="center" py="3xl">
              <ExampleIcon name="Inbox" size={30} color="fg.muted" />
              <Text color="fg.muted">Your inbox is clear.</Text>
            </Stack>
          ) : null}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};

export const ReadingPane = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(pigeonStore);
  const selectedId = usePageSelection(input.host);
  const thread = pigeonMessages(state).find((item) => item.id === selectedId);
  const threads = visiblePigeonMessages(state);
  const index = threads.findIndex((item) => item.id === selectedId);
  const move = (offset: number) => input.host.page.updateParams({ selection: threads[index + offset]?.id });
  useEffect(() => {
    if (thread?.unread && !state.readIds.includes(thread.id)) {
      pigeonStore.setState((state) => ({ ...state, readIds: [...new Set([...state.readIds, thread.id])] }));
    }
  }, [thread?.id, thread?.unread, state.readIds]);
  if (!thread) return <EmptyState title="Select a message to read it." />;
  const archived = state.archivedIds.includes(thread.id);
  const archive = async () => {
    await pigeonStore.setState((state) => ({
      ...state,
      archivedIds: archived ? state.archivedIds.filter((id) => id !== thread.id) : [...state.archivedIds, thread.id],
    }));
    const next = visiblePigeonMessages(pigeonStore.getState());
    await input.host.page.updateParams({ selection: next[Math.min(Math.max(index, 0), next.length - 1)]?.id ?? null });
  };
  return (
    <Stack h="full" overflowY="auto" gap="lg" p="lg">
      <HStack justify="space-between">
        <HStack>
          <IconButton
            aria-label="Close message"
            size="sm"
            variant="ghost"
            onClick={() => input.host.bridge.call("placement.close", {})}
          >
            <ExampleIcon name="X" />
          </IconButton>
          <IconButton
            aria-label={archived ? "Restore to inbox" : "Archive thread"}
            disabled={thread.sent}
            size="sm"
            variant="ghost"
            onClick={archive}
          >
            <ExampleIcon name="Archive" />
          </IconButton>
        </HStack>
        <HStack>
          <IconButton
            aria-label="Previous thread"
            disabled={index <= 0}
            onClick={() => move(-1)}
            size="sm"
            variant="ghost"
          >
            <ExampleIcon name="ChevronLeft" />
          </IconButton>
          <IconButton
            aria-label="Next thread"
            disabled={index < 0 || index >= threads.length - 1}
            onClick={() => move(1)}
            size="sm"
            variant="ghost"
          >
            <ExampleIcon name="ChevronRight" />
          </IconButton>
        </HStack>
      </HStack>
      <Stack gap="sm">
        <HStack align="start">
          <Text flex="1" textStyle="heading/L/semibold">
            {thread.subject}
          </Text>
          <Badge colorPalette="blue">{state.folder}</Badge>
        </HStack>
        <HStack>
          <Box boxSize="10" borderRadius="full" bg="bg.muted" display="grid" placeItems="center">
            <Text textStyle="paragraph/XS/semibold">{initials(thread.sender)}</Text>
          </Box>
          <Stack gap="0" flex="1">
            <Text textStyle="paragraph/S/semibold">{thread.sender}</Text>
            <Text color="fg.muted" textStyle="paragraph/XS/regular">
              {thread.sent ? `To ${thread.email}` : "To me"}
            </Text>
          </Stack>
          <Text color="fg.muted" textStyle="paragraph/XS/regular">
            {thread.time}
          </Text>
        </HStack>
      </Stack>
      <Stack gap="md">
        {thread.body.map((paragraph) => (
          <Text key={paragraph} textStyle="paragraph/M/regular" lineHeight="tall">
            {paragraph}
          </Text>
        ))}
      </Stack>
      <HStack>
        <IconButton
          aria-label="Star message"
          aria-pressed={state.starredIds.includes(thread.id)}
          variant="ghost"
          onClick={() => togglePigeonStar(thread.id)}
        >
          <ExampleIcon name="Star" color={state.starredIds.includes(thread.id) ? "fg.warning" : "fg.muted"} />
        </IconButton>
        <Button
          variant="outline"
          onClick={() =>
            pigeonStore.setState({
              composing: true,
              draft: {
                to: thread.email,
                subject: thread.subject.startsWith("Re:") ? thread.subject : `Re: ${thread.subject}`,
                body: "",
              },
            })
          }
        >
          <ExampleIcon name="Reply" />
          Reply
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            pigeonStore.setState({
              composing: true,
              draft: { to: "", subject: `Fwd: ${thread.subject}`, body: thread.body.join("\n\n") },
            })
          }
        >
          <ExampleIcon name="Forward" />
          Forward
        </Button>
      </HStack>
    </Stack>
  );
};
