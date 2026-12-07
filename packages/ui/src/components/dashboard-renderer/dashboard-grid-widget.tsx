import { useDraggable } from "@dnd-kit/core";
import { Button } from "@ui-sdk/react/button";
import { GripVertical } from "lucide-react";
import type { Ref } from "react";
import { Resizable } from "react-resizable";
import { type measureGrid, placementStyle } from "./dashboard-grid-geometry";
import {
  type DashboardDataSource,
  type DashboardResizeHandle,
  type DashboardWidget,
  widgetLabel,
} from "./dashboard-types";
import { WidgetCard } from "./dashboard-widget";
import { WidgetSettings } from "./dashboard-widget-settings";
import type { useDashboardResize } from "./use-dashboard-resize";

interface GridWidgetProps {
  widget: DashboardWidget;
  originalCustomSourceId?: string;
  hidden: boolean;
  editing: boolean;
  selectedId: string | null;
  sources: DashboardDataSource[];
  moving: boolean;
  showDropPreview: boolean;
  resizing: boolean;
  columns: number;
  metrics: ReturnType<typeof measureGrid> | null;
  resizeController: ReturnType<typeof useDashboardResize>;
  onConfigure: (id: string | null) => void;
  onWidgetChange: (widget: DashboardWidget) => void;
  onRemove: (id: string) => void;
}

const handleNames = { w: "left", e: "right", s: "bottom", sw: "bottom left", se: "bottom right" };
const resizeHandles: DashboardResizeHandle[] = ["w", "e", "sw", "s", "se"];
const verticalResizeHandles: DashboardResizeHandle[] = ["s"];

export function GridWidget(props: GridWidgetProps) {
  const {
    widget,
    originalCustomSourceId,
    hidden,
    editing,
    selectedId,
    sources,
    moving,
    showDropPreview,
    resizing,
    onConfigure,
    onWidgetChange,
    onRemove,
    resizeController,
    columns,
    metrics,
  } = props;
  const draggable = useDraggable({ id: widget.id, disabled: !editing });
  const selected = selectedId === widget.id;
  const source = sources.find(({ id }) => id === widget.source);
  const originalCustomSource = sources.find(({ id }) => id === originalCustomSourceId);
  const label = widgetLabel(widget, source?.name);
  const content = (
    <div
      ref={draggable.setNodeRef}
      className="pstdio-widget-grid-card"
      hidden={hidden}
      style={placementStyle(widget.layout)}
      {...(editing ? { role: "group", "aria-label": `Edit ${label}` } : {})}
      tabIndex={editing ? 0 : undefined}
      data-widget-id={widget.id}
      data-moving={moving}
      data-selected={selected}
      data-resizing={resizing}
    >
      <WidgetCard
        widget={widget}
        hidden={hidden}
        source={source}
        originalCustomSource={originalCustomSource}
        controls={
          editing ? (
            <fieldset className="pstdio-widget-toolbar" data-dashboard-controls="" aria-label={`${label} controls`}>
              <Button
                {...draggable.attributes}
                {...draggable.listeners}
                ref={draggable.setActivatorNodeRef}
                aria-label={`Drag ${label}`}
                title="Drag to move. Space to pick up, arrow keys to move, Enter to drop."
                data-size="2xs"
                data-variant="ghost"
                className="pstdio-widget-drag-handle"
              >
                <GripVertical />
              </Button>
              <WidgetSettings
                widget={widget}
                sources={sources}
                open={selected}
                onOpenChange={(open) => onConfigure(open ? widget.id : null)}
                onChange={onWidgetChange}
                onRemove={() => onRemove(widget.id)}
              />
            </fieldset>
          ) : undefined
        }
      />
      {editing && <div aria-hidden className="pstdio-widget-selection" data-dashboard-selection="" />}
      {showDropPreview && (
        <div aria-hidden className="pstdio-widget-drop" data-drop-active data-dashboard-drop-preview="">
          <div className="pstdio-widget-floating pstdio-widget-size-label">
            {widget.layout.w} × {widget.layout.h}
          </div>
        </div>
      )}
      {resizing && (
        <div aria-hidden className="pstdio-widget-floating pstdio-widget-size-label" data-dashboard-resize-preview="">
          {widget.layout.w} × {widget.layout.h}
        </div>
      )}
    </div>
  );
  const resizeProps = editing && metrics ? resizeController.resizableProps(widget, metrics) : null;
  const axis = columns === 1 ? "y" : "both";
  const handles = columns === 1 ? verticalResizeHandles : resizeHandles;
  // Keep caller content mounted when editing starts or ends.
  return (
    <Resizable
      {...(resizeProps ?? { width: 0, height: 0 })}
      axis={resizeProps ? axis : "none"}
      resizeHandles={resizeProps ? handles : []}
      handle={(axis, ref) => (
        <Button
          ref={ref as Ref<HTMLButtonElement>}
          aria-label={`Resize ${label} from ${handleNames[axis as DashboardResizeHandle]}`}
          title="Drag to resize. Arrow keys move this edge."
          data-dashboard-controls=""
          data-resize-axis={axis}
          data-size="2xs"
          data-variant="ghost"
          className="pstdio-widget-resize-handle"
          onKeyDown={(event) => resizeController.onHandleKeyDown(widget.id, axis as DashboardResizeHandle, event)}
        >
          <div aria-hidden className="pstdio-widget-resize-marker" />
        </Button>
      )}
    >
      {content}
    </Resizable>
  );
}
