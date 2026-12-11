import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { CollectionViewBar } from "@/components/collection-view/collection-view-bar";
import { createExamples } from "../../create-examples";
import { Bar } from "./collection-view-bar-story";
import { storyFilter } from "./collection-view-story-fixtures";

const meta: CanvasMeta<typeof CollectionViewBar> = {
  component: CollectionViewBar,
  fullscreen: true,
};
type Story = CanvasFrame;
export const ManyFilters: Story = {
  id: "patterns-collection-view-filter-row--many-filters",
  render: () => (
    <Box width="full" maxW="folder-picker-width">
      <Bar
        storageKey="preview-many-filter-criteria"
        filter={storyFilter}
        editedSorts={[{ attributeId: "score", direction: "desc" }]}
      />
    </Box>
  ),
};

export const CollectionViewCriteriaExamples = createExamples(meta, { ManyFilters });
