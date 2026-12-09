import { Box, Flex, Text } from "@chakra-ui/react";
import { Activity, ScrollArea } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import hermesLogo from "../assets/hermes.svg" with { type: "text" };
import type { SessionReply } from "./shared";

export const hermes = { name: "Hermes", avatarSrc: `data:image/svg+xml,${encodeURIComponent(hermesLogo)}` };
export const formatTime = (time: string | number) =>
  new Date(time).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function SupervisorActivity({
  actions,
  composer,
  children,
}: {
  actions?: ReactNode;
  composer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Activity.Root aria-label="Project activity" h="full" minH="0" bg="bg" gap="0">
      <Box px="md" py="sm" borderBottomWidth="1px" borderColor="border.subtle">
        <Activity.Header title="Project activity" actions={actions} maxW="48rem" mx="auto" />
      </Box>
      <ScrollArea minH="0" flex="1">
        <Activity.Feed aria-label="Activity feed" py="md" px="lg" maxW="48rem" mx="auto">
          {children}
        </Activity.Feed>
      </ScrollArea>
      {composer && (
        <Box borderTopWidth="1px" borderColor="border.subtle" flexShrink="0" p="md" pe="3.5rem" pb="3.5rem">
          <Box maxW="48rem" mx="auto">
            {composer}
          </Box>
        </Box>
      )}
    </Activity.Root>
  );
}

export function ProjectUpdate({ body, createdAt }: { body: string; createdAt: string }) {
  return (
    <Activity.Timeline>
      <Activity.Event
        actor={hermes}
        timestamp={formatTime(createdAt)}
        role="article"
        aria-label="Hermes · Project update"
      >
        {body}
      </Activity.Event>
    </Activity.Timeline>
  );
}

export function ConversationReply({ reply }: { reply: SessionReply }) {
  const actor = reply.role === "assistant" ? hermes : { name: reply.author ?? "User" };
  return (
    <Activity.Reply
      actor={actor}
      timestamp={reply.createdAt ? formatTime(reply.createdAt) : undefined}
      role="article"
      aria-label={actor.name}
    >
      {reply.text}
    </Activity.Reply>
  );
}

export function CommentComposer({
  ready = true,
  placeholder = "Message Hermes",
  submitLabel = "Send",
  send,
}: {
  ready?: boolean;
  placeholder?: string;
  submitLabel?: string;
  send(message: string): Promise<void>;
}) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async (value: string) => {
    if (!ready) {
      setError("Connect the Hermes gateway before sending.");
      return;
    }
    setSending(true);
    setError(undefined);
    try {
      await send(value);
      setMessage("");
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  };
  return (
    <Flex direction="column" gap="xs">
      {error && (
        <Text role="alert" color="fg.error">
          {error}
        </Text>
      )}
      <Activity.Composer
        variant="compact"
        value={message}
        disabled={sending}
        onChange={setMessage}
        onSubmit={(value) => void submit(value)}
        placeholder={placeholder}
        submitLabel={submitLabel}
      />
    </Flex>
  );
}
