import { closestCenter, DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { GripVertical, Settings2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { MenuSelectionCheck } from "@/components/overlays/menu-selection-check";
import { SearchableMenuInput } from "@/components/overlays/searchable-menu-input";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Switch } from "@/components/primitives/switch";
import { Tooltip } from "@/components/primitives/tooltip";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import { fieldIcon } from "../collection-view/collection-view-field-icon";
import { DisplayMenuSelect } from "../kanban-renderer/display-menu-select";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import type { DataTableSettings } from "./types";

export interface DataTableDisplayMenuProps {
  /** Every column in display order, hidden ones included. */
  columns: AttributeDescriptor[];
  sortControl?: ReactNode;
  settings: DataTableSettings;
  statsAvailable: boolean;
  onSettingsChange: (settings: Partial<DataTableSettings>) => void;
  onColumnVisibilityChange: (columnId: string, visible: boolean) => void;
  onColumnReorder: (activeColumnId: string, overColumnId: string) => void;
}

const SectionLabel = (props: { children: string; end?: string }) => (
  <div
    className="pstdio-row"
    style={{
      paddingInline: "var(--pstdio-space-md)",
      paddingTop: "var(--pstdio-space-md)",
      paddingBottom: "var(--pstdio-space-xs)",
    }}
  >
    <span className="pstdio-table-display-section-name">{props.children}</span>
    {props.end ? <span className="pstdio-table-display-section-count">{props.end}</span> : null}
  </div>
);

interface SettingSwitchProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const SettingSwitch = (props: SettingSwitchProps) => (
  <div style={{ paddingInline: "var(--pstdio-space-md)", paddingBlock: "var(--pstdio-space-xs)" }}>
    <Switch
      checked={props.checked}
      style={{ width: "100%", flexDirection: "row-reverse", justifyContent: "space-between" }}
      onCheckedChange={(details) => props.onChange(details.checked === true)}
    >
      <span className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
        <span className="pstdio-table-display-setting-name">{props.label}</span>
        {props.hint ? <span className="pstdio-table-display-setting-hint">{props.hint}</span> : null}
      </span>
    </Switch>
  </div>
);

interface ColumnRowProps {
  column: AttributeDescriptor;
  checked: boolean;
  onColumnVisibilityChange: (columnId: string, visible: boolean) => void;
}

const ColumnRow = (props: ColumnRowProps) => {
  const { column, checked, onColumnVisibilityChange } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: column.id });
  const FieldIcon = fieldIcon(column);

  return (
    <div
      ref={setNodeRef}
      className="pstdio-table-display-column"
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
    >
      <span className="pstdio-table-display-column-grip" {...attributes} {...listeners}>
        <GripVertical size={14} aria-hidden />
      </span>
      <ListRow
        id={column.id}
        role="button"
        aria-pressed={checked}
        variant="compact"
        flex="1"
        minW="0"
        icon={<FieldIcon size={12} style={{ color: "var(--pstdio-fg-disabled)" }} aria-hidden />}
        label={column.label}
        endContent={<MenuSelectionCheck selected={checked} />}
        onActivate={() => onColumnVisibilityChange(column.id, !checked)}
      />
    </div>
  );
};

/** Table display: every setting here is saved with the view. Column width stays local. */
export const DataTableDisplayMenu = (props: DataTableDisplayMenuProps) => {
  const { popover, contentRef } = useScopedPopover();
  const { columns, settings, statsAvailable, onSettingsChange, onColumnVisibilityChange, onColumnReorder } = props;
  const [query, setQuery] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const needle = query.trim().toLowerCase();
  const filteredColumns = needle ? columns.filter((column) => column.label.toLowerCase().includes(needle)) : columns;
  const shownCount = columns.filter((column) => !settings.hiddenColumns.includes(column.id)).length;
  const groupingOptions = [
    { value: "none", label: "None" },
    ...columns.filter((column) => column.groupable).map((column) => ({ value: column.id, label: column.label })),
  ];

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) onColumnReorder(String(active.id), String(over.id));
  };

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
        aria-label="Table display"
        align="end"
        sideOffset={8}
        data-testid="data-table-display-menu"
        className="pstdio-table-display-menu"
      >
        <SectionLabel>TABLE DISPLAY</SectionLabel>
        {groupingOptions.length > 1 ? (
          <DisplayMenuSelect
            label="Grouping"
            value={settings.grouping}
            options={groupingOptions}
            onSelect={(grouping) => onSettingsChange({ grouping })}
          />
        ) : null}
        {props.sortControl}
        <SettingSwitch
          label="Row numbers"
          checked={settings.rowNumbers}
          onChange={(rowNumbers) => onSettingsChange({ rowNumbers })}
        />
        <DisplayMenuSelect
          label="Row height"
          value={settings.rowHeight ?? "compact"}
          options={[
            { value: "compact", label: "Compact" },
            { value: "comfortable", label: "Comfortable" },
            { value: "tall", label: "Tall" },
          ]}
          onSelect={(rowHeight) => onSettingsChange({ rowHeight: rowHeight as DataTableSettings["rowHeight"] })}
        />
        <SettingSwitch
          label="Wrap rows"
          checked={settings.wrapRows}
          onChange={(wrapRows) => onSettingsChange({ wrapRows })}
        />
        {statsAvailable ? (
          <SettingSwitch
            label="Statistics"
            hint="from column stats"
            checked={settings.showStats}
            onChange={(showStats) => onSettingsChange({ showStats })}
          />
        ) : null}
        <hr className="pstdio-table-display-divider" />
        <SectionLabel end={`${shownCount} of ${columns.length} shown`}>COLUMNS</SectionLabel>
        <SearchableMenuInput value={query} placeholder="Search columns" onValueChange={setQuery} />
        <ScrollArea viewportProps={{ style: { overscrollBehavior: "contain" } }} style={{ maxHeight: "280px" }}>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={columns.map((column) => column.id)} strategy={verticalListSortingStrategy}>
              <div className="pstdio-stack" style={{ gap: "1px", padding: "var(--pstdio-space-xs)" }}>
                {filteredColumns.map((column) => (
                  <ColumnRow
                    key={column.id}
                    column={column}
                    checked={!settings.hiddenColumns.includes(column.id)}
                    onColumnVisibilityChange={onColumnVisibilityChange}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
};
