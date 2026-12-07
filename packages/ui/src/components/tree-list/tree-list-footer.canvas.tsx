import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { TreeList } from "./tree-list";

const meta = {
  title: "UI V1/Design system/Components/Data display/Tree list/Footer",
  component: TreeList,
} satisfies CanvasMeta<typeof TreeList>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const PinnedFooter: Story = {
  id: "components-data-display-tree-list-footer--pinned-footer",
  args: {
    sections: [
      {
        id: "footer",
        nodes: [
          { id: "help", label: "Help" },
          { id: "settings", label: "Settings" },
        ],
      },
    ],
    draggable: true,
    rowVariant: "compact",
    sectionGap: "md",
    nodeGap: "1px",
  },
  decorators: [
    (Story) => (
      <div className="pstdio-stack" data-testid="footer-container" style={{ height: "32rem", width: "20rem", gap: 0 }}>
        <div style={{ flex: "1" }}>
          <p style={{ padding: "var(--pstdio-space-md)" }}>Project navigation</p>
        </div>
        <Story />
      </div>
    ),
  ],
};
