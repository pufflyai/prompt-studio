import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { createTreePaginationFixture } from "./tree-pagination.fixture";
import { WorkbenchTreeView } from "./tree-view";

const History = () => {
  const [, changed] = useState(0);
  const [fixture] = useState(() => createTreePaginationFixture(() => changed((value) => value + 1)));
  const refresh = () => fixture.workbench.views.refreshView("history");
  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-md)",
        height: "calc(var(--ui-spacing) * 96)",
        width: "calc(var(--ui-spacing) * 80)",
      }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flexWrap: "wrap", flexShrink: "0" }}>
        <SdkButton
          onClick={() => {
            fixture.fail = true;
          }}
        >
          Fail next read
        </SdkButton>
        <SdkButton
          onClick={() => {
            fixture.hold = !fixture.hold;
            changed((value) => value + 1);
          }}
        >
          {fixture.hold ? "Release reads" : "Hold reads"}
        </SdkButton>
        <SdkButton
          onClick={() => {
            fixture.hold = false;
            for (const release of fixture.pending.splice(0)) release();
            changed((value) => value + 1);
          }}
        >
          Finish reads
        </SdkButton>
        <SdkButton
          onClick={() => {
            fixture.nested = !fixture.nested;
            refresh();
          }}
        >
          Toggle workspace group
        </SdkButton>
        <SdkButton onClick={refresh}>Refresh</SdkButton>
      </div>
      <output aria-label="Page requests" style={{ flexShrink: "0" }}>
        {fixture.requests}
      </output>
      <WorkbenchTreeView workbench={fixture.workbench} treeViewId="history" />
    </div>
  );
};

const meta = {
  title: "UI V1/Product/Workbench/Navigation/Tree/Infinite session history",
  component: History,
  description:
    "Scroll through bounded pages in the real virtual tree; explore workspace groups, inline Retry, held responses and search changes.",
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof History>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const InfiniteHistory: Story = { id: "workbench-tree-infinite-session-history" };
