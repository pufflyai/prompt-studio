import { GripHorizontal } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { moveColumn } from "./components/column-order";

export interface DashboardWidget {
  id: string;
  title: string;
  content: ReactNode;
  wide?: boolean;
}

export interface DashboardRendererProps {
  label: string;
  widgets: readonly DashboardWidget[];
  onWidgetsChange?: (widgets: DashboardWidget[]) => void;
}

export const DashboardRenderer = ({ label, widgets, onWidgetsChange }: DashboardRendererProps) => {
  const dragged = useRef<string>(null);
  const [over, setOver] = useState<string>();
  const resize = useRef<{ pointerId: number; x: number; width: number; wide: boolean }>(null);
  const [draft, setDraft] = useState<{ id: string; wide: boolean }>();
  const [announcement, setAnnouncement] = useState("");
  const move = (id: string, target: string, edge: "before" | "after") => {
    const order = widgets.map((widget) => widget.id);
    const next = moveColumn(order, id, target, edge);
    if (next === order) return;
    const byId = new Map(widgets.map((widget) => [widget.id, widget]));
    onWidgetsChange?.(next.map((key) => byId.get(key)!));
    setAnnouncement(`${byId.get(id)?.title} moved to position ${next.indexOf(id) + 1}.`);
  };
  const setWide = (widget: DashboardWidget, wide: boolean) => {
    if (Boolean(widget.wide) === wide) return;
    onWidgetsChange?.(widgets.map((item) => (item.id === widget.id ? { ...item, wide } : item)));
    setAnnouncement(`${widget.title} now spans ${wide ? "two columns" : "one column"}.`);
  };
  const clearDrag = () => {
    dragged.current = null;
    setOver(undefined);
  };
  const clearResize = () => {
    resize.current = null;
    setDraft(undefined);
  };
  const readWidth = (x: number, pointerId: number) => {
    const current = resize.current;
    if (!current || current.pointerId !== pointerId) return;
    const distance = x - current.x;
    const threshold = current.width / (current.wide ? 5 : 3);
    return distance > threshold || (current.wide && distance >= -threshold);
  };
  return (
    <section className="pstdio-dashboard" aria-label={label}>
      <div className="pstdio-dashboard-grid">
        {widgets.map((widget, index) => (
          <section
            key={widget.id}
            className="pstdio-dashboard-widget"
            aria-label={widget.title}
            data-wide={(draft?.id === widget.id ? draft.wide : widget.wide) || undefined}
            data-drop-target={over === widget.id || undefined}
            onDragOver={(event) => {
              if (!dragged.current || dragged.current === widget.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setOver(widget.id);
            }}
            onDragLeave={(event) => {
              if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
              setOver((current) => (current === widget.id ? undefined : current));
            }}
            onDrop={(event) => {
              if (!dragged.current) return;
              event.preventDefault();
              const sourceIndex = widgets.findIndex(({ id }) => id === dragged.current);
              move(dragged.current, widget.id, sourceIndex < index ? "after" : "before");
              clearDrag();
            }}
          >
            <header>
              <h2>{widget.title}</h2>
              {onWidgetsChange && (
                <button
                  type="button"
                  className="pstdio-dashboard-move"
                  aria-label={`Move ${widget.title}`}
                  aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                  draggable
                  onDragStart={(event) => {
                    dragged.current = widget.id;
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", widget.id);
                  }}
                  onDragEnd={clearDrag}
                  onKeyDown={(event) => {
                    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                    event.preventDefault();
                    const previous = event.key === "ArrowLeft";
                    const target = widgets[index + (previous ? -1 : 1)];
                    if (target) move(widget.id, target.id, previous ? "before" : "after");
                  }}
                >
                  <GripHorizontal aria-hidden="true" />
                </button>
              )}
            </header>
            {widget.content}
            {onWidgetsChange && (
              <button
                type="button"
                className="pstdio-dashboard-resize"
                aria-label={`Resize ${widget.title}`}
                aria-keyshortcuts="ArrowLeft ArrowRight"
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  resize.current = {
                    pointerId: event.pointerId,
                    x: event.clientX,
                    width: event.currentTarget.parentElement?.getBoundingClientRect().width ?? 0,
                    wide: Boolean(widget.wide),
                  };
                }}
                onPointerMove={(event) => {
                  const wide = readWidth(event.clientX, event.pointerId);
                  if (wide !== undefined) {
                    setDraft((current) =>
                      current?.id === widget.id && current.wide === wide ? current : { id: widget.id, wide },
                    );
                  }
                }}
                onPointerUp={(event) => {
                  const wide = readWidth(event.clientX, event.pointerId);
                  if (wide !== undefined) setWide(widget, wide);
                  clearResize();
                }}
                onPointerCancel={clearResize}
                onLostPointerCapture={clearResize}
                onKeyDown={(event) => {
                  if (event.key === "Escape") clearResize();
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  setWide(widget, event.key === "ArrowRight");
                }}
              />
            )}
          </section>
        ))}
      </div>
      <p role="status" data-slot="visually-hidden">
        {announcement}
      </p>
    </section>
  );
};
