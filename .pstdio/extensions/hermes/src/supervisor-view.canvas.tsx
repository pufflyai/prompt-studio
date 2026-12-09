import { Box, Button, HStack, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { useState } from "react";
import { CommentComposer, ConversationReply, ProjectUpdate, SupervisorActivity } from "./supervisor-view";

export default { title: "Project Planning/Hermes Supervisor", fullscreen: true };

export const Supervisor = () => {
  const [comments, setComments] = useState<string[]>([]);
  const [showReplies, setShowReplies] = useState(true);
  return (
    <Box h="full" minH="400px">
      <SupervisorActivity
        actions={
          <Text color="fg.muted" textStyle="label/XS">
            Hermes connected
          </Text>
        }
        composer={<CommentComposer send={async (message) => setComments((previous) => [message, ...previous])} />}
      >
        {comments.map((comment, index) => (
          <Activity.Comment key={`${index}:${comment}`} actor={{ name: "You" }} tone="sent">
            {comment}
          </Activity.Comment>
        ))}
        <ProjectUpdate body="PS-42 · Verify published packages moved to Done." createdAt="2026-01-03T10:02:00Z" />
        <Activity.Comment
          actor={{ name: "You" }}
          tone="sent"
          replies={
            showReplies && (
              <ConversationReply
                reply={{
                  id: "reply",
                  role: "assistant",
                  text: "The backlog contains 3 tickets.",
                  createdAt: Date.parse("2026-01-03T10:01:00Z"),
                }}
              />
            )
          }
          composer={
            <HStack p="sm">
              <Button size="xs" variant="ghost" onClick={() => setShowReplies(!showReplies)}>
                {showReplies ? "Hide replies" : "Show replies"}
              </Button>
              <Button size="xs" variant="ghost">
                Open Hermes session
              </Button>
            </HStack>
          }
        >
          How many tickets are in the backlog?
        </Activity.Comment>
      </SupervisorActivity>
    </Box>
  );
};
