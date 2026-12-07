import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { DisplayMenuSelect } from "./display-menu";

const LongGroupingMenu = () => {
  const [value, setValue] = useState("none");
  return (
    <div style={{ width: "18rem" }}>
      <DisplayMenuSelect
        label="Grouping"
        value={value}
        onSelect={setValue}
        options={[
          { value: "none", label: "None" },
          ...Array.from({ length: 30 }, (_, index) => ({ value: String(index), label: `Property ${index + 1}` })),
        ]}
      />
      <p data-testid="grouping">{value}</p>
    </div>
  );
};
const meta: CanvasMeta = { title: "UI V1/Design system/Patterns/Collection view/Display select" };
export default meta;
type Story = CanvasFrame;
export const LongOptions: Story = {
  id: "patterns-collection-view-display-select--long-options",
  render: () => <LongGroupingMenu />,
};
