import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ReviewQueueLayout } from "./review-queue-layout";

const items = [
  { id: "1", shorthand: "PS-25", title: "Decide when to roll out the new project settings" },
  { id: "2", shorthand: "PS-19", title: "Check the activity feed" },
];
const meta: CanvasMeta<typeof ReviewQueueLayout> = {
  title: "Extensions/Planner/Review Queue",
  component: ReviewQueueLayout,
  decorators: [
    (Story) => (
      <Box h="full">
        <Story />
      </Box>
    ),
  ],
  args: {
    items,
    total: 2,
    offset: 0,
    select: () => {},
    move: () => {},
    retry: () => {},
    t: (key, value, args) => (value ?? key).replace(/{{(\w+)}}/g, (_, name) => String(args?.[name] ?? "")),
  },
};
export default meta;
type Frame = CanvasFrame<typeof ReviewQueueLayout>;
export const Choose: Frame = { id: "extensions-planner-review-queue--choose", args: {} };
export const Selected: Frame = {
  id: "extensions-planner-review-queue--selected",
  args: { selectedId: "2", children: <Text p="md">Check the activity feed</Text> },
};
export const Empty: Frame = { id: "extensions-planner-review-queue--empty", args: { items: [], total: 0 } };
