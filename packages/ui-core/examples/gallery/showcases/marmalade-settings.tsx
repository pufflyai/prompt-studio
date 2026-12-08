import { type DockPosition, WorkbenchSettingsDialog } from "@pstdio/ui-core/workbench";

const inspectorPositions = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "floating", label: "Floating" },
] as const;

export const MarmaladeSettings = ({
  open,
  onOpenChange,
  inspectorVisible,
  onInspectorVisibilityChange,
  inspectorPosition,
  onInspectorPositionChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inspectorVisible: boolean;
  onInspectorVisibilityChange: (visible: boolean) => void;
  inspectorPosition: DockPosition;
  onInspectorPositionChange: (position: DockPosition) => void;
}) => (
  <WorkbenchSettingsDialog
    open={open}
    onOpenChange={onOpenChange}
    groups={[
      {
        id: "layout",
        title: "Workspace layout",
        fields: [
          {
            id: "visibility",
            type: "boolean",
            label: "Show inspector",
            value: inspectorVisible,
            onChange: onInspectorVisibilityChange,
          },
          {
            id: "position",
            type: "selection",
            label: "Inspector position",
            options: inspectorPositions,
            value: inspectorPosition,
            onChange: (value) => {
              const position = inspectorPositions.find((option) => option.value === value);
              if (position) onInspectorPositionChange(position.value);
            },
          },
        ],
      },
    ]}
  />
);
