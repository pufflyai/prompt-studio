import { Box, Flex } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { buildAnalysis } from "../analysis";
import { channelNames, mediaRules } from "../sites";
import { Conversation } from "../thread/conversation";
import { PostInsights, ThreadInsights } from "../thread/insights";
import { NewPostDraft } from "../thread/new-post";
import { RadarStory, storyAnalysis, storyIdeas, storyPost, storyThread } from "../webview/story-fixtures";
import { AnalysisSections } from "./analysis-sections";

export default { title: "Extensions/Social radar/Analysis and threads" };
const analysis = {
  decorators: [
    (Story) => (
      <Box p="lg" maxW="7xl">
        <Story />
      </Box>
    ),
  ],
  render: ({ empty }: { empty: boolean }) => (
    <AnalysisSections
      analysis={empty ? buildAnalysis({ threads: [], days: 14 }) : storyAnalysis}
      channelNames={channelNames([])}
      onOpenMention={() => {}}
    />
  ),
} satisfies CanvasFrame;
export const FourteenDays = {
  ...analysis,
  name: "Analysis",
  args: { empty: false },
  controls: { empty: { type: "boolean", label: "No threads yet" } },
};
const meta: CanvasMeta = {
  decorators: [
    (Story) => (
      <RadarStory>
        <Box p="lg">
          <Story />
        </Box>
      </RadarStory>
    ),
  ],
};

type Story = CanvasFrame;
export const ThreadMockup: Story = {
  decorators: meta.decorators,
  id: "extensions-social-radar-thread--thread-mockup",
  name: "Thread",
  render: () => (
    <Flex gap="lg">
      <Box flex="1" maxW="3xl">
        <Conversation thread={storyThread} ideas={storyIdeas} onEditIdea={() => {}} onIdeaStatus={() => {}} />
      </Box>
      <Box w="sm">
        <ThreadInsights thread={storyThread} />
      </Box>
    </Flex>
  ),
};
export const NewPost: Story = {
  decorators: meta.decorators,
  id: "extensions-social-radar-thread--new-post",
  render: () => (
    <Flex gap="lg">
      <Box flex="1" maxW="3xl">
        <NewPostDraft
          post={storyPost}
          channelName="X"
          mediaRule={mediaRules.x}
          onEdit={() => {}}
          onDismiss={() => {}}
          onPosted={() => {}}
        />
      </Box>
      <Box w="sm">
        <PostInsights post={storyPost} sourceTitles={{ "thread-1": storyThread.title }} onOpenSource={() => {}} />
      </Box>
    </Flex>
  ),
};
