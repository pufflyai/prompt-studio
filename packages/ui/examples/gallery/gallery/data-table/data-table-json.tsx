import { Box } from "@chakra-ui/react";
import { DataTable, type DataTableProps } from "@/components/data-table";
import { createExamples } from "../../create-examples";
import { friendlyJsonRows } from "./data-table.story-fixtures";

const meta = {
  component: DataTable,
};
export const FriendlyJson = {
  id: "components-data-display-data-table--friendly-json",
  args: {
    data: friendlyJsonRows,
    hiddenColumns: ["id"],
    columnRenderers: { Profile: { type: "json" } },
    toolbarStorageKey: "preview-data-table-friendly-json",
  },
  render: (args: DataTableProps) => (
    <Box width="100%" maxWidth="820px" height="420px" marginX="auto" padding="sm" background="bg">
      <DataTable {...args} />
    </Box>
  ),
};

export const DataTableJsonExamples = createExamples(meta, { FriendlyJson });
