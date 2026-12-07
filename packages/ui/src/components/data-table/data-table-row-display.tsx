import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Settings2 } from "lucide-react";
import { Switch } from "@/components/primitives/switch";
import { useScopedPopover } from "@/utils/use-scoped-popover";

interface DataTableRowDisplaySwitchProps {
  showDivider?: boolean;
  wrapRows: boolean;
  onWrapRowsChange: (wrapRows: boolean) => void;
}

export const DataTableRowDisplaySwitch = (props: DataTableRowDisplaySwitchProps) => {
  const { showDivider = false, wrapRows, onWrapRowsChange } = props;

  return (
    <div
      style={{
        borderBottomWidth: showDivider ? "1px" : undefined,
        borderBottomStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
        padding: "var(--pstdio-space-md)",
      }}
    >
      <Switch
        checked={wrapRows}
        style={{ width: "100%", flexDirection: "row-reverse", justifyContent: "space-between" }}
        onCheckedChange={(details) => onWrapRowsChange(details.checked === true)}
      >
        <span style={{ fontSize: "var(--pstdio-font-label)" }}>Wrap rows</span>
      </Switch>
    </div>
  );
};

interface DataTableRowDisplayMenuProps extends DataTableRowDisplaySwitchProps {
  compact?: boolean;
}

export const DataTableRowDisplayMenu = (props: DataTableRowDisplayMenuProps) => {
  const { compact = false, wrapRows, onWrapRowsChange } = props;
  const { popover, contentRef } = useScopedPopover();
  return (
    <Popover {...popover}>
      <PopoverTrigger
        aria-label="Display settings"
        render={<Button data-size={compact ? "xs" : "sm"} data-variant="ghost" data-icon="true" />}
      >
        <Settings2 size={14} aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        aria-label="Display settings"
        align={compact ? "start" : "end"}
        sideOffset={8}
        className="pstdio-edit-table-display-menu"
      >
        <DataTableRowDisplaySwitch wrapRows={wrapRows} onWrapRowsChange={onWrapRowsChange} />
      </PopoverContent>
    </Popover>
  );
};
