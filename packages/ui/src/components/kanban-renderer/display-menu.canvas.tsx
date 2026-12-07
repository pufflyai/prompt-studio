import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { DisplayMenu } from "./display-menu";
import { buildDisplayPropertyOptions, buildGroupingOptions } from "./kanban-renderer-helpers";
import type { AttributeDescriptor, KanbanRendererSettings } from "./types";
import { DEFAULT_KANBAN_RENDERER_SETTINGS } from "./types";

const attributes: AttributeDescriptor[] = [
  {
    id: "status",
    label: "Status",
    type: { kind: "enum", options: [{ value: "todo", label: "Todo" }] },
    filterable: true,
    groupable: true,
    sortable: true,
    displayable: true,
  },
  {
    id: "assignee",
    label: "Assignee",
    type: { kind: "user" },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  {
    id: "updated",
    label: "Updated",
    type: { kind: "date" },
    sortable: true,
    displayable: true,
  },
];
const meta: CanvasMeta = {
  title: "UI V1/Design system/Patterns/Kanban renderer/Display menu",
};
export default meta;
type Story = CanvasFrame;
const Wrapper = (props: { initialSettings?: KanbanRendererSettings } = {}) => {
  const [settings, setSettings] = useState<KanbanRendererSettings>(
    props.initialSettings ?? DEFAULT_KANBAN_RENDERER_SETTINGS,
  );
  return (
    <div style={{ padding: "var(--pstdio-space-2xl)" }}>
      <DisplayMenu
        settings={settings}
        groupingOptions={buildGroupingOptions(attributes)}
        displayPropertyOptions={buildDisplayPropertyOptions(attributes)}
        onViewModeChange={(value) => setSettings((current) => ({ ...current, viewMode: value }))}
        onColumnGroupingChange={(value) => setSettings((current) => ({ ...current, columnGrouping: value }))}
        onRowGroupingChange={(value) => setSettings((current) => ({ ...current, rowGrouping: value }))}
        onDisplayPropertyToggle={(value) =>
          setSettings((current) => ({
            ...current,
            displayProperties: current.displayProperties.includes(value)
              ? current.displayProperties.filter((entry) => entry !== value)
              : [...current.displayProperties, value],
          }))
        }
      />
      <p data-testid="view-mode-value" style={{ marginTop: "var(--pstdio-space-lg)" }}>
        {settings.viewMode}
      </p>
      <p data-testid="column-grouping-value" style={{ marginTop: "var(--pstdio-space-lg)" }}>
        {settings.columnGrouping}
      </p>
      <p data-testid="display-properties-value" style={{ marginTop: "var(--pstdio-space-lg)" }}>
        {settings.displayProperties.join(",")}
      </p>
    </div>
  );
};
export const Default: Story = {
  id: "patterns-kanban-renderer-display-menu--default",
  render: () => <Wrapper />,
};
export const ToggleViewMode: Story = {
  id: "patterns-kanban-renderer-display-menu--toggle-view-mode",
  render: () => <Wrapper />,
};
