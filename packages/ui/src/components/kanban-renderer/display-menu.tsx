import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { List, Settings2, SquareKanban } from "lucide-react";
import { normalizeSubGroupings } from "pstdio-api-contracts/collections";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import { DisplayMenuSelect } from "./display-menu-select";
import { type MenuOption, resolveSubGroupingOptions } from "./kanban-renderer-helpers";
import { ResourceListGroupingControls } from "./resource-list-grouping-controls";
import type { KanbanRendererSettings } from "./types";
import "./display-menu.css";

interface DisplayMenuProps {
  settings: KanbanRendererSettings;
  resourceList?: boolean;
  onShowChildrenChange?: (show: boolean) => void;
  onSubGroupingsChange?: (subGroupings: string[]) => void;
  sortControl?: ReactNode;
  groupingOptions: MenuOption[];
  displayPropertyOptions: MenuOption[];
  onViewModeChange: (value: KanbanRendererSettings["viewMode"]) => void;
  onColumnGroupingChange: (value: string) => void;
  onRowGroupingChange: (value: string) => void;
  onDisplayPropertyToggle: (property: string) => void;
}

export { DisplayMenuSelect, type DisplayMenuSelectProps } from "./display-menu-select";

const SectionLabel = (props: { children: string }) => (
  <span className="pstdio-board-display-label">{props.children}</span>
);

export const DisplayMenu = (props: DisplayMenuProps) => {
  const { popover, contentRef } = useScopedPopover();
  const {
    settings,
    groupingOptions,
    displayPropertyOptions,
    onViewModeChange,
    onColumnGroupingChange,
    onRowGroupingChange,
    onDisplayPropertyToggle,
  } = props;
  return (
    <Popover {...popover}>
      <Tooltip content="Display" disabled={popover.open}>
        <PopoverTrigger
          aria-label="Display settings"
          render={<Button data-size="xs" data-variant="ghost" data-icon="true" />}
        >
          <Settings2 size={14} aria-hidden />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        ref={contentRef}
        align="end"
        sideOffset={8}
        aria-label="Display"
        className="pstdio-board-display-menu"
      >
        <SectionLabel>DISPLAY</SectionLabel>
        {props.resourceList ? null : (
          <div className="pstdio-board-display-mode">
            <Button
              data-size="xs"
              data-variant="ghost"
              aria-pressed={settings.viewMode === "list"}
              onClick={() => onViewModeChange("list")}
            >
              <List size={14} aria-hidden />
              List
            </Button>
            <Button
              data-size="xs"
              data-variant="ghost"
              aria-pressed={settings.viewMode === "board"}
              onClick={() => onViewModeChange("board")}
            >
              <SquareKanban size={14} aria-hidden />
              Board
            </Button>
          </div>
        )}

        <DisplayMenuSelect
          label="Grouping"
          value={settings.columnGrouping}
          options={groupingOptions}
          onSelect={(value) => {
            onColumnGroupingChange(value);
            if (value === "none" || value === settings.rowGrouping) onRowGroupingChange("none");
            // Keep stored levels valid for the new grouping, so saved views never carry stale ones.
            if (props.resourceList) props.onSubGroupingsChange?.(normalizeSubGroupings(value, settings.subGroupings));
          }}
        />
        {props.resourceList ? (
          <>
            <ResourceListGroupingControls
              settings={settings}
              groupingOptions={groupingOptions}
              onSubGroupingsChange={(subGroupings) => props.onSubGroupingsChange?.(subGroupings)}
            />
            <DisplayMenuSelect
              label="Child rows"
              value={settings.showChildren === false ? "hide" : "show"}
              options={[
                { value: "show", label: "Show" },
                { value: "hide", label: "Hide" },
              ]}
              onSelect={(value) => props.onShowChildrenChange?.(value === "show")}
            />
          </>
        ) : (
          <DisplayMenuSelect
            label="Sub-grouping"
            value={settings.rowGrouping}
            options={resolveSubGroupingOptions(groupingOptions, settings.columnGrouping)}
            onSelect={onRowGroupingChange}
          />
        )}

        {props.sortControl}
        <SectionLabel>PROPERTIES</SectionLabel>
        <div
          className="pstdio-row"
          style={{
            paddingInline: "var(--pstdio-space-md)",
            paddingBottom: "var(--pstdio-space-md)",
            flexWrap: "wrap",
            gap: "var(--pstdio-space-xs)",
          }}
        >
          {displayPropertyOptions.map((option) => {
            const active = settings.displayProperties.includes(option.value);
            return (
              <Button
                key={option.value}
                data-size="xs"
                data-variant="ghost"
                aria-pressed={active}
                onClick={() => onDisplayPropertyToggle(option.value)}
              >
                {option.label}
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
};
