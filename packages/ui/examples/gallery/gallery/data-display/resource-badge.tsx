import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { MissingResourceBadge, ResourceBadge } from "@/components/primitives/resource-badge";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof ResourceBadge> = {
  component: ResourceBadge,
};
type Story = CanvasFrame<typeof ResourceBadge>;
const Default: Story = {
  id: "components-data-display-resource-badge--default",
  args: {
    fileName: "workspace/analysis/report.md",
    tone: "neutral",
    size: "md",
  },
};
const Missing: Story = {
  id: "components-data-display-resource-badge--missing",
  render: () => <MissingResourceBadge referenceId="missing/resource.md" />,
};
const WithoutTooltip: Story = {
  id: "components-data-display-resource-badge--without-tooltip",
  args: { ...Default.args, tooltip: false },
};

export const ResourceBadgeExamples = createExamples(meta, { Default, Missing, WithoutTooltip });
