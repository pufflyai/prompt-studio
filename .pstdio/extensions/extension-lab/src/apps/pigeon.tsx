import { Box, Button, HStack, IconButton, Input, InputGroup, Separator, Stack, Text } from "@chakra-ui/react";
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

export const Avatar = (props: { name: string }) => (
  <Box
    aria-hidden="true"
    boxSize="8"
    flexShrink={0}
    borderRadius="full"
    bg="bg.muted"
    color="fg.muted"
    display="grid"
    placeItems="center"
    fontSize="xs"
    fontWeight="medium"
  >
    {initials(props.name)}
  </Box>
);

const useActiveThread = (input: ExampleViewInput) => {
  const selectedId = usePageSelection(input.host);
  const state = useExampleStore(pigeonStore);
  const threads = visiblePigeonMessages(state);
  return { state, threads, activeId: selectedId === undefined ? threads[0]?.id : selectedId };
};

export const Inbox = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const { state, threads, activeId } = useActiveThread(input);
  const open = async (id: string) => {
    await input.host.page.updateParams({ selection: id });
    await input.host.navigate({ kind: "panel", panel: pigeonReader });
  };
  // The showcase opens with its reading pane visible; reveal it once when the inbox mounts.
  useEffect(() => {
    void input.host.navigate({ kind: "panel", panel: pigeonReader });
  }, [input.host]);
  return (
    <Stack h="full" gap="0" fontFamily="heading">
      <Stack gap="comfortable" p="sm" flexShrink={0}>
        <Text as="h1" fontFamily="display" fontSize={{ base: "3xl", md: "4xl" }} lineHeight="1" letterSpacing="tight">
          {state.folder}
        </Text>
        <InputGroup startElement={<ExampleIcon name="Search" size={14} color="fg.muted" />}>
          <Input
            aria-label="Search mail"
            placeholder="Search mail"
            size="xs"
            bg="bg.subtle"
            value={state.query}
            onChange={(event) => pigeonStore.setState({ query: event.target.value })}
          />
        </InputGroup>
      </Stack>
      <Composer host={input.host} />
      <ScrollArea flex="1" minH="0">
        <Stack gap="0" aria-label="Mail conversations">
          {threads.map((thread) => (
            <PigeonInboxRow
              key={thread.id}
              thread={thread}
              selected={activeId === thread.id}
              onOpen={() => void open(thread.id)}
            />
          ))}
          {!threads.length && <EmptyState title="No messages in this view." />}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};

export const ReadingPane = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const { state, threads, activeId } = useActiveThread(input);
  const thread = pigeonMessages(state).find((item) => item.id === activeId);
  useEffect(() => {
    if (thread?.unread && !state.readIds.includes(thread.id)) {
      pigeonStore.setState((current) => ({ ...current, readIds: [...new Set([...current.readIds, thread.id])] }));
    }
  }, [thread?.id, thread?.unread, state.readIds]);
  if (!thread) return <EmptyState title="Select a message to read it." />;
  const archived = state.archivedIds.includes(thread.id);
  const starred = state.starredIds.includes(thread.id);
  const archive = async () => {
    await pigeonStore.setState((current) => ({
      ...current,
      archivedIds: archived
        ? current.archivedIds.filter((id) => id !== thread.id)
        : [...current.archivedIds, thread.id],
    }));
    await input.host.page.updateParams({ selection: threads.find((item) => item.id !== thread.id)?.id ?? null });
  };
  return (
    <ScrollArea h="full">
      <Stack as="article" gap="5" p="sm" fontFamily="heading">
        <Text as="h1" fontFamily="display" fontSize={{ base: "3xl", md: "4xl" }} lineHeight="1.1" letterSpacing="tight">
          {thread.subject}
        </Text>
        <HStack gap="xs">
          <Avatar name={thread.sender} />
          <Stack gap="0">
            <Text fontWeight="bold">{thread.sender}</Text>
            <Text fontSize="xs" color="fg.muted">
              {thread.sent ? `To ${thread.email}` : "To Ari Park"} · {thread.time}
            </Text>
          </Stack>
        </HStack>
        <Separator />
        {thread.body.map((paragraph) => (
          <Text key={paragraph} fontFamily="document" fontSize="lg" lineHeight="1.7">
            {paragraph}
          </Text>
        ))}
        <HStack gap="xs">
          <Button
            variant="outline"
            size="sm"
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
            <ExampleIcon name="Reply" size={14} /> Reply
          </Button>
          <IconButton
            aria-label="Star message"
            aria-pressed={starred}
            variant="ghost"
            size="sm"
            color={starred ? "border.accent" : "fg"}
            onClick={() => togglePigeonStar(thread.id)}
          >
            <ExampleIcon name="Star" />
          </IconButton>
          {!thread.sent && (
            <IconButton
              aria-label={archived ? "Restore to inbox" : "Archive message"}
              variant="ghost"
              size="sm"
              onClick={() => void archive()}
            >
              <ExampleIcon name={archived ? "ArchiveRestore" : "Archive"} />
            </IconButton>
          )}
        </HStack>
      </Stack>
    </ScrollArea>
  );
};
