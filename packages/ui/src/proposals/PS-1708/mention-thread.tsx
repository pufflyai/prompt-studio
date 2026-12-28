import { Box, Button, HStack, Icon, IconButton, Stack, Text } from "@chakra-ui/react";
import { Bot, Reply, User } from "lucide-react";
import { useState } from "react";
import { Activity } from "../../components/activity";
import { AlertMessage } from "../../components/primitives/alert";
import { ResourceBadge } from "../../components/primitives/resource-badge";
import { SessionIndicator } from "../../components/primitives/session-indicator";
import { MentionComposer } from "./mention-composer";
import { agents, type Comment, mentionParts, people } from "./mention-data";

const actorName = (id: string) => [...people, ...agents].find((item) => item.id === id)?.name ?? id;

const CommentBody = (props: { comment: Comment; viewer: string; onRetry: () => void }) => {
  const { comment, viewer, onRetry } = props;
  const agent = agents.find((item) => item.id === comment.agent?.id);
  const state = comment.agent?.state;
  return (
    <Stack gap="xs">
      <Text as="div" whiteSpace="pre-wrap">
        {mentionParts(comment.body).map((part, index) => {
          const person = people.find((item) => part === `@${item.name}`);
          if (!person && !agents.some((item) => part === `@${item.name}`)) return part;
          return (
            <ResourceBadge
              key={index}
              fileName={part}
              size="sm"
              tone={person?.id === viewer ? "accent" : undefined}
              tooltip={false}
              icon={<Icon as={person ? User : Bot} boxSize="3" aria-hidden />}
              display="inline-flex"
              verticalAlign="middle"
            />
          );
        })}
      </Text>
      {agent && (state === "working" || state === "answered") && (
        <HStack gap="xs" color="fg.muted">
          <SessionIndicator status={state === "working" ? "in_progress" : "completed"} />
          <Text role="status">{state === "working" ? `${agent.name} is working` : `${agent.name} replied`}</Text>
          {/* Sessions are private, so only the person who started the agent gets this button. */}
          {agent.owner === viewer && (
            <Button variant="ghost" size="xs">
              Open session
            </Button>
          )}
        </HStack>
      )}
      {agent && state === "failed" && (
        <AlertMessage
          status="error"
          title={`${agent.name} did not start`}
          dismissible={false}
          endElement={agent.owner === viewer ? <Button onClick={onRetry}>Retry</Button> : undefined}
        >
          {agent.name} is not signed in on this computer. Your comment was posted.
        </AlertMessage>
      )}
    </Stack>
  );
};

interface MentionThreadProps {
  comments: Comment[];
  viewer: string;
  shared: boolean;
  highlighted?: string;
  onPublish: (body: string, replyToId?: string) => void;
  onRetry: (id: string) => void;
}

export const MentionThread = (props: MentionThreadProps) => {
  const { comments, viewer, shared, highlighted, onPublish, onRetry } = props;
  const [replyingTo, setReplyingTo] = useState<string>();
  return (
    <Activity.Root aria-label="Activity">
      <Activity.Header />
      <Activity.Feed>
        {comments
          .filter((comment) => !comment.replyToId)
          .map((comment) => (
            <Activity.Comment
              key={comment.id}
              actor={{ name: actorName(comment.author) }}
              timestamp="Just now"
              tone={highlighted === comment.id ? "attention" : "default"}
              actions={
                <IconButton
                  size="2xs"
                  variant="ghost"
                  aria-label="Reply"
                  onClick={() => setReplyingTo(replyingTo === comment.id ? undefined : comment.id)}
                >
                  <Reply />
                </IconButton>
              }
              replies={comments
                .filter((reply) => reply.replyToId === comment.id)
                .map((reply) => (
                  <Activity.Reply
                    key={reply.id}
                    actor={{ name: actorName(reply.author) }}
                    timestamp="Just now"
                    bg={highlighted === reply.id ? "bg.warning" : undefined}
                  >
                    <CommentBody comment={reply} viewer={viewer} onRetry={() => onRetry(reply.id)} />
                  </Activity.Reply>
                ))}
              composer={
                replyingTo === comment.id ? (
                  <Box p="sm">
                    <MentionComposer
                      viewer={viewer}
                      shared={shared}
                      placeholder="Leave a reply…"
                      autoFocus
                      onSubmit={(body) => {
                        onPublish(body, comment.id);
                        setReplyingTo(undefined);
                      }}
                    />
                  </Box>
                ) : undefined
              }
            >
              <CommentBody comment={comment} viewer={viewer} onRetry={() => onRetry(comment.id)} />
            </Activity.Comment>
          ))}
      </Activity.Feed>
      <MentionComposer
        key={viewer}
        viewer={viewer}
        shared={shared}
        placeholder="Leave a comment, @ to mention…"
        onSubmit={(body) => onPublish(body)}
      />
    </Activity.Root>
  );
};
