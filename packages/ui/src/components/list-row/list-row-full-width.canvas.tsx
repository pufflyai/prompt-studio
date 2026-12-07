import { Kbd } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Check, FileText, Folder } from "lucide-react";
import { ListRow } from "./list-row";

const meta: CanvasMeta<typeof ListRow> = {
  title: "UI V1/Design system/Components/Data display/List row/Full width",
  component: ListRow,
};
export default meta;
type Story = CanvasFrame<typeof ListRow>;
export const OverlayRows: Story = {
  id: "components-data-display-list-row-full-width--overlay-rows",
  render: () => (
    <div
      style={{
        maxWidth: "32rem",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
        overflow: "hidden",
      }}
    >
      <div className="pstdio-stack" style={{ gap: 0 }}>
        <ListRow
          variant="full-width"
          id="palette-entry"
          label="Open command palette"
          description="Global commands"
          icon={<FileText size={14} />}
          endContent={
            <div className="pstdio-row" style={{ gap: "1px" }}>
              <Kbd size="sm">mod</Kbd>
              <Kbd size="sm">K</Kbd>
            </div>
          }
          isSelected
        />
        <ListRow
          variant="full-width"
          id="project-entry"
          label="Prompt Studio"
          description="/Users/au-re/Documents/Projects/prompt-studio"
          icon={<Folder size={14} />}
          endContent={<Check size={14} />}
        />
      </div>
    </div>
  ),
};
