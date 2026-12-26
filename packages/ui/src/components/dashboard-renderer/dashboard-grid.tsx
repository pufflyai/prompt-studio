import { Box, useSlotRecipe } from "@chakra-ui/react";
import {
  DndContext,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ReorderSettle } from "@/components/primitives/drag-image";
import { glideFrom } from "@/components/primitives/drag-motion";
import { dashboardRecipe } from "@/theme/recipes/dashboard";
import { dragAnchor, measureGrid } from "./dashboard-grid-geometry";
import { GridWidget } from "./dashboard-grid-widget";
import { dashboardColumns, previewWidgetMove, projectWidgets, resizeWidget } from "./dashboard-layout";
import type { DashboardDataSource, DashboardLayoutMode, DashboardWidget, GridPlacement } from "./dashboard-types";
import { useDashboardResize } from "./use-dashboard-resize";

interface GridProps {
  widgets: DashboardWidget[];
  hiddenWidgets: DashboardWidget[];
  originalCustomSources: ReadonlyMap<string, string> | null;
  editing: boolean;
  mode: DashboardLayoutMode;
  selectedId: string | null;
  sources: DashboardDataSource[];
  onChange: (widgets: DashboardWidget[]) => void;
  onConfigure: (id: string | null) => void;
  onWidgetChange: (widget: DashboardWidget) => void;
  onRemove: (id: string) => void;
  onGestureStart: () => void;
}
interface DragSession {
  id: string;
  origin: GridPlacement;
  anchor: { x: number; y: number };
  delta: { x: number; y: number };
  metrics: ReturnType<typeof measureGrid>;
}

/** Widgets that make room glide to their new cells while another one moves. */
const useMakingRoom = (grid: RefObject<HTMLDivElement | null>, movingId: string | undefined, layout: string) => {
  const places = useRef(new Map<string, { left: number; top: number }>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new layout is what moves the widgets being measured.
  useLayoutEffect(() => {
    const next = new Map<string, { left: number; top: number }>();
    for (const widget of grid.current?.querySelectorAll<HTMLElement>("[data-widget-id]") ?? []) {
      const id = widget.dataset.widgetId!;
      const place = { left: widget.offsetLeft, top: widget.offsetTop };
      next.set(id, place);
      const previous = places.current.get(id);
      if (!movingId || id === movingId || !previous) continue;
      const rect = widget.getBoundingClientRect();
      glideFrom(widget, {
        left: rect.left + previous.left - place.left,
        top: rect.top + previous.top - place.top,
      });
    }
    places.current = next;
  }, [grid, movingId, layout]);
};

interface GridSurfaceProps {
  grid: RefObject<HTMLDivElement | null>;
  columns: number;
  rowCount: number;
  hidden: boolean;
  editing: boolean;
  onEscape: () => void;
  children: ReactNode;
}
function GridSurface(props: GridSurfaceProps) {
  const { grid, columns, rowCount, hidden, editing, onEscape, children } = props;
  const styles = useSlotRecipe({ recipe: dashboardRecipe })();
  const { setNodeRef } = useDroppable({ id: "dashboard-grid", disabled: !editing });
  return (
    <Box
      ref={(element: HTMLDivElement | null) => {
        grid.current = element;
        setNodeRef(element);
      }}
      css={styles.grid}
      hidden={hidden}
      data-dashboard-grid=""
      data-columns={columns}
      data-editing={editing}
      style={{ "--dashboard-grid-rows": rowCount } as CSSProperties}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") onEscape();
      }}
    >
      {editing && (
        <Box css={styles.guides} aria-hidden data-dashboard-grid-guides="">
          {Array.from({ length: columns * rowCount }, (_, index) => (
            <Box key={index} css={styles.guideCell} />
          ))}
        </Box>
      )}
      {children}
    </Box>
  );
}

export function DashboardGrid(props: GridProps) {
  const { widgets, hiddenWidgets, originalCustomSources, editing, mode, onChange, onRemove, onGestureStart } = props;
  const grid = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(12);
  const [metrics, setMetrics] = useState<ReturnType<typeof measureGrid> | null>(null);
  const [dragSession, setDrag] = useState<DragSession | null>(null);
  const drag = editing ? dragSession : null;
  useEffect(() => {
    if (!editing) setDrag(null);
  }, [editing]);
  const projected = projectWidgets(widgets, columns);
  const resizing = useDashboardResize({ widgets, projected, columns, mode, editing, grid, onChange, onGestureStart });
  const candidate = drag && {
    ...drag.origin,
    x: Math.max(0, Math.min(columns - drag.origin.w, drag.origin.x + Math.round(drag.delta.x / drag.metrics.column))),
    y: Math.max(0, drag.origin.y + Math.round(drag.delta.y / drag.metrics.row)),
  };
  const move =
    drag && candidate
      ? previewWidgetMove(widgets, drag.id, candidate, columns, mode, {
          position: {
            x: drag.anchor.x + drag.delta.x / drag.metrics.column,
            y: drag.anchor.y + drag.delta.y / drag.metrics.row,
          },
          gapRatio: drag.metrics.gap / drag.metrics.row,
        })
      : null;
  const preview = move?.widgets ?? widgets;
  const sized = resizing.resize
    ? resizeWidget(preview, resizing.resize.id, resizing.resize.size, columns, mode, resizing.resize.handle)
    : preview;
  const visible = projectWidgets(sized, columns);
  useMakingRoom(grid, drag?.id, JSON.stringify([columns, visible.map(({ id, layout }) => [id, layout])]));
  // Keep removed cards in the same keyed list so Cancel restores their content state.
  const cards = [...visible, ...hiddenWidgets];
  useEffect(() => {
    if (!grid.current) return;
    const element = grid.current;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.width) return;
      const nextColumns = dashboardColumns(entry.contentRect.width);
      setColumns(nextColumns);
      const next = measureGrid(element, nextColumns);
      setMetrics((previous) =>
        previous?.column === next.column &&
        previous.row === next.row &&
        previous.scale === next.scale &&
        previous.gap === next.gap
          ? previous
          : next,
      );
    });
    observer.observe(grid.current);
    return () => observer.disconnect();
  }, []);
  const coordinateGetter: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
    if (!grid.current) return;
    const step = measureGrid(grid.current, columns);
    const directions: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step.column, y: 0 },
      ArrowRight: { x: step.column, y: 0 },
      ArrowUp: { x: 0, y: -step.row },
      ArrowDown: { x: 0, y: step.row },
    };
    const direction = directions[event.code];
    if (direction) {
      event.preventDefault();
      return { x: currentCoordinates.x + direction.x, y: currentCoordinates.y + direction.y };
    }
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );
  const rowCount =
    Math.max(1, ...visible.map((widget) => widget.layout.y + widget.layout.h)) + (editing && mode === "free" ? 3 : 0);
  const remove = (id: string) => {
    setDrag(null);
    resizing.cancel();
    onRemove(id);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => (args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args))}
      accessibility={{
        screenReaderInstructions: {
          draggable: "Press Space to pick up a widget, arrow keys to move it, Enter to drop, or Escape to cancel.",
        },
      }}
      onDragStart={({ active, activatorEvent }) => {
        const widget = projected.find((item) => item.id === active.id);
        if (!editing || !widget || !grid.current) return;
        onGestureStart();
        setDrag({
          id: widget.id,
          origin: widget.layout,
          anchor: dragAnchor(grid.current, widget.layout, activatorEvent, columns),
          delta: { x: 0, y: 0 },
          metrics: measureGrid(grid.current, columns),
        });
      }}
      onDragMove={({ delta }) =>
        setDrag((previous) =>
          editing && previous
            ? {
                ...previous,
                delta,
              }
            : null,
        )
      }
      onDragEnd={({ over }) => {
        if (editing && move && move.type !== "none" && over) onChange(preview);
        setDrag(null);
      }}
      onDragCancel={() => setDrag(null)}
    >
      <ReorderSettle />
      <GridSurface
        grid={grid}
        columns={columns}
        rowCount={rowCount}
        hidden={!visible.length}
        editing={editing && visible.length > 0}
        onEscape={resizing.cancel}
      >
        {cards.map((widget, index) => {
          const hidden = index >= visible.length;
          return (
            <GridWidget
              key={widget.id}
              {...props}
              widget={drag?.id === widget.id ? { ...widget, layout: drag.origin } : widget}
              originalCustomSourceId={originalCustomSources?.get(widget.id)}
              hidden={hidden}
              editing={editing && !hidden}
              moving={drag?.id === widget.id}
              resizing={resizing.resize?.id === widget.id}
              resizeController={resizing}
              columns={columns}
              metrics={metrics}
              onRemove={remove}
            />
          );
        })}
      </GridSurface>
    </DndContext>
  );
}
