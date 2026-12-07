import { useState } from "react";
import { SelectionMenu } from "@/components/param-editor/inputs/selection-menu";
import { SegmentedControl } from "@/components/primitives/segmented-control";
import { exampleSources, initialWidgets } from "./dashboard-fixtures";
import { compactWidgets } from "./dashboard-layout";
import { DashboardRenderer } from "./dashboard-renderer";
import type { DashboardDefinition } from "./dashboard-types";

export function DashboardExample() {
  const [size, setSize] = useState("desktop");
  const [behavior, setBehavior] = useState("editable");
  const behaviors = [
    { id: "editable", name: "Editable" },
    { id: "readonly", name: "Read only" },
    { id: "failure", name: "Save failure" },
  ];
  const [value, setValue] = useState<DashboardDefinition>(() => ({
    widgets: compactWidgets(initialWidgets),
    mode: "vertical",
  }));
  const [days, setDays] = useState(7);
  const periods = [
    { id: "7", name: "Last 7 days" },
    { id: "3", name: "Last 3 days" },
  ];
  return (
    <div
      className="pstdio-stack"
      style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)", minWidth: 0 }}
    >
      <div
        className="pstdio-row"
        style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "var(--pstdio-space-lg)" }}
      >
        <SelectionMenu
          triggerAriaLabel="Example behavior"
          triggerLabel={behaviors.find(({ id }) => id === behavior)?.name}
          options={behaviors}
          selectedIds={[behavior]}
          multiSelect={false}
          onToggle={setBehavior}
        />
        <span>Preview size</span>
        <SegmentedControl
          aria-label="Preview size"
          value={size}
          onValueChange={setSize}
          options={[
            { value: "desktop", label: "Desktop" },
            { value: "tablet", label: "Tablet" },
            { value: "phone", label: "Phone" },
          ]}
        />
      </div>
      <div className="pstdio-widget-dashboard-preview" data-size={size}>
        <DashboardRenderer
          value={value}
          onChange={
            behavior === "readonly"
              ? undefined
              : async (next) => {
                  if (behavior === "failure") throw new Error("The example could not save. Choose Editable to retry.");
                  setValue(next);
                }
          }
          sources={exampleSources(days)}
          actions={
            <SelectionMenu
              triggerAriaLabel="Date range"
              triggerLabel={periods.find(({ id }) => id === String(days))?.name}
              options={periods}
              selectedIds={[String(days)]}
              multiSelect={false}
              onToggle={(value) => setDays(Number(value))}
            />
          }
        />
      </div>
    </div>
  );
}
