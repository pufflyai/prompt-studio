import { useEffect, useState } from "react";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { DataTable } from "./data-table";

const LiveRowActions = () => {
  const [revision, setRevision] = useState(0);
  const [openedRevision, setOpenedRevision] = useState<number>();
  useEffect(() => {
    const refresh = setInterval(() => setRevision((value) => value + 1), 1000);
    return () => clearInterval(refresh);
  }, []);
  return (
    <div style={{ height: "100%", padding: "var(--pstdio-space-xl)" }}>
      <p data-testid="data-revision">Latest revision: {revision}</p>
      <p data-testid="opened-revision">Opened revision: {openedRevision ?? "None"}</p>
      <DataTable
        data={[{ id: "invoice", Invoice: "INV-001", Revision: revision }]}
        hiddenColumns={["id"]}
        selectionMode="multiple"
        getRowId={(row) => String(row.id)}
        getRowActions={() => [{ label: "Open invoice", onSelect: (row) => setOpenedRevision(Number(row.Revision)) }]}
        toolbarStorageKey="preview-live-row-actions"
      />
    </div>
  );
};
const exampleMeta = {
  title: "UI V1/Design system/Components/Data display/Data table/Live updates",
  component: LiveRowActions,
};
export default {
  title: "UI V1/Design system/Components/Data display/Data table/Live updates",
  fullscreen: true,
};
const RowActionsDuringRefresh = {
  id: "components-data-display-data-table-live-updates--row-actions-during-refresh",
  render: () => <LiveRowActions />,
};
const StatisticsRowActivation = () => {
  const [opened, setOpened] = useState(false);
  return (
    <div style={{ height: "100%", padding: "var(--pstdio-space-xl)" }}>
      <p>{opened ? "Opened invoice" : "Select an invoice"}</p>
      <DataTable
        data={Array.from({ length: 5 }, (_, index) => ({ Invoice: `INV-00${index + 1}`, Amount: index + 1 }))}
        columnStats={{ Invoice: { type: "top-values", limit: 5 }, Amount: { type: "histogram" } }}
        defaultSettings={{ showStats: true }}
        onRowClick={() => setOpened(true)}
        toolbarStorageKey="preview-statistics-row-activation"
      />
    </div>
  );
};
const RowActivationWithStatistics = {
  id: "components-data-display-data-table-live-updates--row-activation-with-statistics",
  render: () => <StatisticsRowActivation />,
};

const Examples = createCanvasExampleNavigator(exampleMeta, { RowActionsDuringRefresh, RowActivationWithStatistics });
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as RowActionsDuringRefresh };
