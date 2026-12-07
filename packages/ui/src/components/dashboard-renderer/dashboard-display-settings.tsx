import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Settings2 } from "lucide-react";
import { DisplayMenuSelect } from "@/components/kanban-renderer/display-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import { type DashboardLayoutMode, layoutModes } from "./dashboard-types";

interface DashboardDisplaySettingsProps {
  mode: DashboardLayoutMode;
  onModeChange: (mode: DashboardLayoutMode) => void;
  disabled?: boolean;
}

export function DashboardDisplaySettings(props: DashboardDisplaySettingsProps) {
  const { mode, onModeChange, disabled } = props;
  const container = useUiPortalContainer();
  const scoped = useScopedOpen<{ open?: boolean; onOpenChange?: (details: { open: boolean }) => void }>({});
  return (
    <Popover
      container={container ?? globalThis.document?.body}
      open={scoped.open}
      onOpenChange={(open) => scoped.onOpenChange?.({ open })}
    >
      <Tooltip content="Display">
        <PopoverTrigger
          render={<Button data-variant="ghost" data-size="2xs" />}
          aria-label="Display settings"
          disabled={disabled}
        >
          <Settings2 data-pstdio-icon="base" aria-hidden />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        className="pstdio-widget-settings pstdio-widget-display-settings"
        aria-label="Dashboard display settings"
        align="end"
      >
        <PopoverTitle>Dashboard display</PopoverTitle>
        <DisplayMenuSelect
          label="Layout"
          value={mode}
          options={layoutModes.map(({ id, name }) => ({ value: id, label: name }))}
          onSelect={(value) => onModeChange(value as DashboardLayoutMode)}
        />
      </PopoverContent>
    </Popover>
  );
}
