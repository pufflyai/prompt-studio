import { Box, Button, Flex, HStack, Stack, Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { useEffect, useState } from "react";
import { withGalleryTheme } from "../../../examples/gallery/gallery-frame";
import { SegmentedControl } from "../../components/primitives/segmented-control";
import { type Comment, initialComments, mentionedAgent, mentionedPeople } from "./mention-data";
import { MentionThread } from "./mention-thread";
import { MentionsPopover } from "./mentions-popover";

export default {
  title: "Proposals/PS-1708 Mention people and agents",
  fullscreen: true,
  decorators: [withGalleryTheme],
  description:
    "Type @ in a comment to mention a person or start an agent. Mention Jordan Lee, then view as Jordan to read it from the status bar. Mention an agent to see it work and reply. No real records or sessions are created.",
} satisfies CanvasMeta;

export const MentionFlow = () => {
  const [viewer, setViewer] = useState("sam");
  const [project, setProject] = useState("shared");
  const [start, setStart] = useState("works");
  const [comments, setComments] = useState<Comment[]>(initialComments);
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const [highlighted, setHighlighted] = useState<string>();
  const working = comments.find((comment) => comment.agent?.state === "working");

  useEffect(() => {
    if (!working?.agent) return;
    const { id: agentId } = working.agent;
    const timer = setTimeout(() => {
      setComments((current) => [
        ...current.map((comment) =>
          comment.id === working.id ? { ...comment, agent: { id: agentId, state: "answered" as const } } : comment,
        ),
        {
          id: `${working.id}-answer`,
          author: agentId,
          body: "The dialog removes its trigger before it closes, so focus has nowhere to return. I can keep the trigger mounted.",
          replyToId: working.replyToId ?? working.id,
        },
      ]);
    }, 2500);
    return () => clearTimeout(timer);
  }, [working]);

  const publish = (body: string, replyToId?: string) => {
    const agent = mentionedAgent(body, viewer);
    setComments((current) => [
      ...current,
      {
        id: `comment-${current.length}`,
        author: viewer,
        body,
        replyToId,
        agent: agent && { id: agent.id, state: start === "works" ? "working" : "failed" },
      },
    ]);
  };

  const retry = (id: string) =>
    setComments((current) =>
      current.map((comment) =>
        comment.id === id && comment.agent
          ? { ...comment, agent: { id: comment.agent.id, state: "working" as const } }
          : comment,
      ),
    );

  return (
    <Stack h="full" minH="40rem" gap="0" bg="bg" color="fg">
      <HStack flexWrap="wrap" gap="md" p="sm" borderBottomWidth="1px" borderColor="border.subtle">
        <SegmentedControl
          aria-label="View as"
          value={viewer}
          onValueChange={(value) => {
            setViewer(value);
            setHighlighted(undefined);
          }}
          options={[
            { value: "sam", label: "View as Sam" },
            { value: "jordan", label: "View as Jordan" },
          ]}
        />
        <SegmentedControl
          aria-label="Project"
          value={project}
          onValueChange={setProject}
          options={[
            { value: "shared", label: "Shared project" },
            { value: "local", label: "Only on this computer" },
          ]}
        />
        <SegmentedControl
          aria-label="Agent start"
          value={start}
          onValueChange={setStart}
          options={[
            { value: "works", label: "Agent starts" },
            { value: "fails", label: "Agent fails to start" },
          ]}
        />
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            setComments(initialComments);
            setRead(new Set());
            setHighlighted(undefined);
          }}
        >
          Reset
        </Button>
      </HStack>
      <Box flex="1" minH="0" overflowY="auto" p="lg">
        <Stack gap="lg" maxW="40rem" mx="auto">
          <Text textStyle="heading/S/medium">PS-123 · Restore keyboard focus</Text>
          <MentionThread
            comments={comments}
            viewer={viewer}
            shared={project === "shared"}
            highlighted={highlighted}
            onPublish={publish}
            onRetry={retry}
          />
        </Stack>
      </Box>
      <Flex justify="flex-end" h="8" px="sm" borderTopWidth="1px" borderColor="border.subtle">
        {project === "shared" && (
          <MentionsPopover
            mentions={comments.filter(
              (comment) =>
                comment.author !== viewer && mentionedPeople(comment.body).some((person) => person.id === viewer),
            )}
            read={read}
            onOpen={(id) => {
              setRead((current) => new Set(current).add(id));
              setHighlighted(id);
            }}
          />
        )}
      </Flex>
    </Stack>
  );
};
