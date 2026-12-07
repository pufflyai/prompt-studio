import { Badge, Box, Button, IconButton, Input, Stack, Text, Textarea } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useEffect } from "react";
import { initials, useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { pigeonReader } from "../pigeon-refs";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { pigeonThreads } from "./pigeon-data";
import { PigeonInboxRow } from "./pigeon-inbox-row";
import { pigeonStore } from "./pigeon-state";

export const Inbox = (props: { input: ExampleViewInput }) => {
  const selectedId = usePageSelection(props.input.host);
  const state = useExampleStore(pigeonStore);
  const select = async (id: string) => {
    await props.input.host.page.updateParams({ selection: id });
    await props.input.host.navigate({ kind: "panel", panel: pigeonReader });
  };
  const messages =
    state.folder === "Sent"
      ? state.sent.map((message) => ({
          id: message.id,
          sender: message.to,
          subject: message.subject,
          preview: message.body,
          body: [message.body],
          time: "Just now",
          unread: false,
          starred: false,
        }))
      : pigeonThreads.map((thread) => ({ ...thread, unread: thread.unread && !state.readIds.includes(thread.id) }));
  const threads = messages.filter(
    (thread) =>
      (state.folder === "Archive" ? state.archivedIds.includes(thread.id) : !state.archivedIds.includes(thread.id)) &&
      (state.folder !== "Starred" || state.starredIds.includes(thread.id)) &&
      `${thread.sender} ${thread.subject} ${thread.preview}`.toLowerCase().includes(state.query.toLowerCase()),
  );
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        position: "relative",
        overflow: "hidden",
        gap: 0,
        backgroundColor: "var(--ui-background)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          paddingInline: "var(--pstdio-space-2xl)",
          paddingBlock: "var(--pstdio-space-xl)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
          <Text textStyle="heading/M/semibold">{state.folder}</Text>
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            {threads.length} conversations
          </Text>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
          <IconButton aria-label="Refresh inbox" disabled size="sm" variant="ghost">
            <ExampleIcon name="RefreshCw" />
          </IconButton>
          <IconButton aria-label="More inbox actions" disabled size="sm" variant="ghost">
            <ExampleIcon name="EllipsisVertical" />
          </IconButton>
        </div>
      </div>
      {state.composing ? (
        <Box position="absolute" inset="0" zIndex="modal" bg="bg.overlay" display="grid" placeItems="center">
          <Composer />
        </Box>
      ) : null}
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
              <p style={{ color: "var(--ui-muted-foreground)" }}>Your inbox is clear.</p>
            </Stack>
          ) : null}
        </Stack>
      </ScrollArea>
    </div>
  );
};

export const ReadingPane = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(pigeonStore);
  const selectedId = usePageSelection(input.host);
  const thread = [
    ...pigeonThreads,
    ...state.sent.map((message) => ({
      id: message.id,
      sender: message.to,
      subject: message.subject,
      preview: message.body,
      body: [message.body],
      time: "Just now",
      unread: false,
      starred: false,
    })),
  ].find((item) => item.id === selectedId);
  useEffect(() => {
    if (thread?.unread && !state.readIds.includes(thread.id)) {
      pigeonStore.setState({ readIds: [...state.readIds, thread.id] });
    }
  }, [thread?.id, thread?.unread, state.readIds]);
  if (!thread) return null;
  const archive = () => {
    pigeonStore.setState({ archivedIds: [...state.archivedIds, thread.id] });
    void input.host.page.updateParams({ selection: null });
  };
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflowY: "auto",
        gap: "var(--pstdio-space-2xl)",
        padding: "var(--pstdio-space-2xl)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
          <IconButton
            aria-label="Close message"
            size="sm"
            variant="ghost"
            onClick={() => input.host.bridge.call("placement.close", {})}
          >
            <ExampleIcon name="X" />
          </IconButton>
          <IconButton aria-label="Archive thread" size="sm" variant="ghost" onClick={archive}>
            <ExampleIcon name="Archive" />
          </IconButton>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
          <IconButton
            aria-label="Previous thread"
            onClick={() =>
              input.host.page.updateParams({
                selection:
                  pigeonThreads[
                    (pigeonThreads.findIndex((item) => item.id === thread.id) + pigeonThreads.length - 1) %
                      pigeonThreads.length
                  ].id,
              })
            }
            size="sm"
            variant="ghost"
          >
            <ExampleIcon name="ChevronLeft" />
          </IconButton>
          <IconButton
            aria-label="Next thread"
            onClick={() =>
              input.host.page.updateParams({
                selection:
                  pigeonThreads[(pigeonThreads.findIndex((item) => item.id === thread.id) + 1) % pigeonThreads.length]
                    .id,
              })
            }
            size="sm"
            variant="ghost"
          >
            <ExampleIcon name="ChevronRight" />
          </IconButton>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
        <div style={{ display: "flex", gap: "var(--pstdio-space-md, 0.5rem)", alignItems: "start" }}>
          <Text flex="1" textStyle="heading/L/semibold">
            {thread.subject}
          </Text>
          <Badge colorPalette="blue">{state.folder}</Badge>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
          <div
            style={{
              width: "calc(var(--ui-spacing) * 10)",
              height: "calc(var(--ui-spacing) * 10)",
              borderRadius: "9999px",
              backgroundColor: "var(--ui-muted)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Text textStyle="paragraph/XS/semibold">{initials(thread.sender)}</Text>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 0, flex: "1" }}>
            <Text textStyle="paragraph/S/semibold">{thread.sender}</Text>
            <Text color="fg.muted" textStyle="paragraph/XS/regular">
              to me
            </Text>
          </div>
          <Text color="fg.muted" textStyle="paragraph/XS/regular">
            {thread.time}
          </Text>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
        {thread.body.map((paragraph) => (
          <Text key={paragraph} textStyle="paragraph/M/regular" lineHeight="tall">
            {paragraph}
          </Text>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
        <Button
          variant="outline"
          onClick={() =>
            pigeonStore.setState({
              composing: true,
              draft: { to: thread.sender, subject: `Re: ${thread.subject}`, body: "" },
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
      </div>
    </div>
  );
};

export const Composer = () => {
  const state = useExampleStore(pigeonStore);
  const close = () => pigeonStore.setState({ composing: false });
  return (
    <Stack
      w={{ base: "calc(100vw - 2rem)", md: "xl" }}
      maxH="80dvh"
      bg="bg.panel"
      borderRadius="xl"
      overflow="hidden"
      boxShadow="2xl"
      gap="0"
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          paddingInline: "var(--pstdio-space-xl)",
          paddingBlock: "var(--pstdio-space-lg)",
          backgroundColor: "var(--ui-muted)",
          justifyContent: "space-between",
        }}
      >
        <Text textStyle="paragraph/S/semibold">New message</Text>
        <IconButton aria-label="Close composer" size="xs" variant="ghost" onClick={close}>
          <ExampleIcon name="X" />
        </IconButton>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          padding: "var(--pstdio-space-xl)",
          gap: "var(--pstdio-space-lg)",
        }}
      >
        <Input
          aria-label="To"
          variant="flushed"
          placeholder="To"
          value={state.draft.to}
          onChange={(event) => pigeonStore.setState({ draft: { ...state.draft, to: event.target.value } })}
        />
        <Input
          aria-label="Subject"
          variant="flushed"
          placeholder="Subject"
          value={state.draft.subject}
          onChange={(event) => pigeonStore.setState({ draft: { ...state.draft, subject: event.target.value } })}
        />
        <Textarea
          aria-label="Message body"
          minH="48"
          border="0"
          resize="none"
          placeholder="Write a message"
          value={state.draft.body}
          onChange={(event) => pigeonStore.setState({ draft: { ...state.draft, body: event.target.value } })}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--pstdio-space-md, 0.5rem)",
            justifyContent: "space-between",
          }}
        >
          <Button
            disabled={!state.draft.to || !state.draft.subject || !state.draft.body}
            onClick={() =>
              pigeonStore.setState({
                sent: [...state.sent, { id: crypto.randomUUID(), ...state.draft }],
                draft: { to: "", subject: "", body: "" },
                composing: false,
              })
            }
          >
            <ExampleIcon name="Send" />
            Send
          </Button>
          <IconButton
            aria-label="Discard draft"
            variant="ghost"
            onClick={() => {
              pigeonStore.setState({ draft: { to: "", subject: "", body: "" } });
              close();
            }}
          >
            <ExampleIcon name="Trash2" />
          </IconButton>
        </div>
      </div>
    </Stack>
  );
};
