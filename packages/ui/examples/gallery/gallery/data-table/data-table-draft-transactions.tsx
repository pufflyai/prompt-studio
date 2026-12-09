import { Button, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { DataTable } from "@/components/data-table/data-table";
import type { DataTableEditModeColumn, DataTableEditTarget, RowData } from "@/components/data-table/types";
import { createExamples } from "../../create-examples";

const DraftTransactionsScene = () => {
  const [data, setData] = useState<RowData[]>([
    { id: "edited", name: "left" },
    { id: "other", name: "keep" },
  ]);
  const [columns, setColumns] = useState<DataTableEditModeColumn[]>([{ id: "name", label: "Name", alignment: null }]);
  const [counts, setCounts] = useState({ opened: 0, disposed: 0 });
  const createDraft = (target: DataTableEditTarget) => {
    setCounts((current) => ({ ...current, opened: current.opened + 1 }));
    return {
      commit(value: string) {
        if (target.kind === "cell")
          setData((current) =>
            current.map((row) => (row.id === target.rowId ? { ...row, [target.columnId]: value } : row)),
          );
        else
          setColumns((current) =>
            current.map((column) => (column.id === target.columnId ? { ...column, label: value } : column)),
          );
      },
      dispose() {
        setCounts((current) => ({ ...current, disposed: current.disposed + 1 }));
      },
    };
  };
  return (
    <Stack gap="md">
      <Button
        size="xs"
        alignSelf="start"
        onClick={() => setData((current) => current.filter((row) => row.id !== "edited"))}
      >
        Remove edited row
      </Button>
      <Text data-testid="draft-transactions" textStyle="label/S/regular">
        {counts.opened} opened, {counts.disposed} disposed
      </Text>
      <DataTable
        data={data}
        isReadOnly={false}
        getRowId={(row) => String(row.id)}
        editMode={{ columns, onColumnsChange: setColumns, onDataChange: setData, createDraft }}
      />
    </Stack>
  );
};

const meta = {
  component: DataTable,
} satisfies CanvasMeta<typeof DataTable>;
type Story = CanvasFrame<typeof meta>;

export const RemovedTarget: Story = {
  id: "components-data-display-data-table-draft-transactions--removed-target",
  render: () => <DraftTransactionsScene />,
};

export const DataTableDraftTransactionsExamples = createExamples(meta, { RemovedTarget });
