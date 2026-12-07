import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { DataTable } from "./data-table";

const data = Array.from({ length: 24 }, (_, index) => ({ Name: `Item ${index + 1}`, Amount: index + 1 }));
const meta: CanvasMeta<typeof DataTable> = {
  title: "UI V1/Design system/Components/Data display/Data table/Display settings",
  component: DataTable,
  decorators: [
    (Story) => (
      <div style={{ height: "calc(var(--ui-spacing) * 96)", padding: "var(--pstdio-space-lg)" }}>
        <Story />
      </div>
    ),
  ],
  args: { data, initialPageSize: 10 },
};
export default {
  title: "UI V1/Design system/Components/Data display/Data table/Display settings",
  fullscreen: true,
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

const Examples = createCanvasExampleNavigator(meta, { EnableStatistics, FilteredPagination });
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as EnableStatistics };
