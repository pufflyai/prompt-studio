import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { DataTable } from "@/components/data-table/data-table";
import { createExamples } from "../../create-examples";

const data = Array.from({ length: 24 }, (_, index) => ({ Name: `Item ${index + 1}`, Amount: index + 1 }));
const meta: CanvasMeta<typeof DataTable> = {
  component: DataTable,
  decorators: [
    (Story) => (
      <Box height="96" padding="sm">
        <Story />
      </Box>
    ),
  ],
  args: { data, initialPageSize: 10 },
};
type Story = CanvasFrame<typeof DataTable>;
/** Drag the header to move a column or drag its highlighted divider to resize it. Select the active sort again to clear it. */
const EnableStatistics: Story = {
  id: "components-data-display-data-table-display--enable-statistics",
  args: {
    fullWidth: true,
    toolbarStorageKey: "preview-enable-table-statistics",
    defaultSettings: { showStats: false },
    columnStats: { Amount: { type: "histogram", bins: 4 } },
  },
};
/** Pagination remains available when the filtered result spans several pages. */
const FilteredPagination: Story = {
  id: "components-data-display-data-table-display--filtered-pagination",
  args: {
    toolbarStorageKey: "preview-filtered-table-pagination",
    defaultFilter: { conjunction: "and", rules: [{ attributeId: "Amount", condition: "gt", value: 3 }] },
  },
};

export const DataTableDisplayExamples = createExamples(meta, { EnableStatistics, FilteredPagination });
