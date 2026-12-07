import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { LayoutDashboard, Pencil, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { SelectionMenu } from "@/components/param-editor/inputs/selection-menu";
import { DashboardDisplaySettings } from "./dashboard-display-settings";
import { DashboardGrid } from "./dashboard-grid";
import { appendWidget, compactWidgets } from "./dashboard-layout";
import {
  type DashboardDefinition,
  type DashboardRendererProps,
  type DashboardWidget,
  sourcesForKind,
  widgetKinds,
  widgetLabel,
} from "./dashboard-types";
import "./dashboard-renderer.css";

interface AppliedDashboard {
  definition: DashboardDefinition;
  earlierDefinitions: readonly DashboardDefinition[];
}

function sameSeriesColors(first: DashboardWidget["seriesColors"], second: DashboardWidget["seriesColors"]) {
  if (first === second) return true;
  const entries = Object.entries(first ?? {});
  return (
    entries.length === Object.keys(second ?? {}).length && entries.every(([key, color]) => second?.[key] === color)
  );
}

function sameDefinition(first: DashboardDefinition, second: DashboardDefinition) {
  if (first === second) return true;
  if (first.mode !== second.mode || first.widgets.length !== second.widgets.length) return false;
  return first.widgets.every((widget, index) => {
    const other = second.widgets[index];
    return (
      widget.id === other.id &&
      widget.kind === other.kind &&
      widget.source === other.source &&
      widget.title === other.title &&
      widget.description === other.description &&
      widget.color === other.color &&
      sameSeriesColors(widget.seriesColors, other.seriesColors) &&
      widget.layout.x === other.layout.x &&
      widget.layout.y === other.layout.y &&
      widget.layout.w === other.layout.w &&
      widget.layout.h === other.layout.h
    );
  });
}

function useAppliedDashboard(value: DashboardDefinition, editable: boolean) {
  const [applied, setApplied] = useState<AppliedDashboard | null>(null);
  // The caller can publish an earlier save while the current Apply is waiting.
  const committedValue = useRef(value);
  useLayoutEffect(() => {
    committedValue.current = value;
  }, [value]);
  // The caller may publish any earlier save while the latest layout is still awaiting refresh.
  const awaitingRefresh =
    applied && editable && applied.earlierDefinitions.some((earlier) => sameDefinition(earlier, value));
  if (applied && !awaitingRefresh) setApplied(null);
  return {
    saved: awaitingRefresh ? applied.definition : value,
    markApplied: (definition: DashboardDefinition) => {
      const currentValue = committedValue.current;
      const earlierDefinitions = awaitingRefresh ? [...applied.earlierDefinitions, applied.definition] : [value];
      const stillWaitingForValue = earlierDefinitions.some((earlier) => sameDefinition(earlier, currentValue));
      setApplied(
        stillWaitingForValue && !sameDefinition(definition, currentValue)
          ? {
              definition,
              earlierDefinitions: earlierDefinitions.filter((earlier) => !sameDefinition(earlier, definition)),
            }
          : null,
      );
    },
  };
}

export function DashboardRenderer(props: DashboardRendererProps) {
  const { value, sources, onChange, title = "Overview", actions, renderToolbar } = props;
  const container = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const { saved, markApplied } = useAppliedDashboard(value, Boolean(onChange));
  const [draft, setDraft] = useState<DashboardDefinition | null>(null);
  const [originalCustomSources, setOriginalCustomSources] = useState<ReadonlyMap<string, string> | null>(null);
  const [removedCustomWidgets, setRemovedCustomWidgets] = useState<DashboardWidget[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [saveError, setSaveError] = useState("");
  const [applying, setApplying] = useState(false);
  const editing = draft !== null && Boolean(onChange);
  const definition = editing && draft ? draft : saved;
  const { widgets, mode } = definition;
  const hiddenWidgets = editing ? removedCustomWidgets : [];
  const widgetButton = (id: string) =>
    container.current?.querySelector<HTMLButtonElement>(`[data-configure-widget="${CSS.escape(id)}"]`);
  const startEditing = () => {
    setOriginalCustomSources(
      new Map(saved.widgets.filter(({ kind }) => kind === "custom").map(({ id, source }) => [id, source])),
    );
    setDraft(saved);
  };
  const finishEditing = () => {
    setDraft(null);
    setOriginalCustomSources(null);
    setRemovedCustomWidgets([]);
    setSelectedId(null);
    setSaveError("");
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const apply = async () => {
    if (!onChange || applying) return;
    setApplying(true);
    setSaveError("");
    try {
      await onChange(definition);
      markApplied(definition);
      finishEditing();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not apply dashboard changes.");
    } finally {
      setApplying(false);
    }
  };
  const availableKinds = widgetKinds.filter(({ id }) => sourcesForKind(sources, id).length > 0);
  const add = (id: string) => {
    const kind = availableKinds.find((option) => option.id === id);
    if (!draft || !kind) return;
    const source = sourcesForKind(sources, kind.id)[0];
    if (!source) return;
    const defaults = kind.id === "custom" ? source.customWidgetDefaults : undefined;
    const widget: DashboardWidget = {
      id: crypto.randomUUID(),
      title: kind.id === "custom" ? "" : `New ${kind.name.toLowerCase()}`,
      ...defaults,
      kind: kind.id,
      source: source.id,
      layout: { x: 0, y: 0, w: 6, h: kind.id === "metric" ? 3 : 8 },
    };
    setDraft({ ...definition, widgets: appendWidget(widgets, widget, mode) });
    setSelectedId(null);
    requestAnimationFrame(() => {
      widgetButton(widget.id)?.scrollIntoView({ block: "nearest" });
      setSelectedId(widget.id);
    });
    setAnnouncement(`${widgetLabel(widget, source.name)} added.`);
  };
  const remove = (id: string) => {
    const index = widgets.findIndex((widget) => widget.id === id);
    const removed = widgets[index];
    if (!removed) return;
    if (removed.kind === "custom" || originalCustomSources?.has(id)) {
      setRemovedCustomWidgets((previous) => [...previous, removed]);
    }
    const next = widgets[index + 1] ?? widgets[index - 1];
    setDraft({
      ...definition,
      widgets: compactWidgets(
        widgets.filter((widget) => widget.id !== id),
        mode,
      ),
    });
    setSelectedId(null);
    const source = sources.find(({ id }) => id === removed.source);
    setAnnouncement(`${widgetLabel(removed, source?.name)} removed.`);
    requestAnimationFrame(() => (next ? widgetButton(next.id) : applyButton.current)?.focus());
  };

  const controls = (
    <fieldset className="pstdio-widget-dashboard-actions" aria-label="Dashboard controls">
      {actions}
      {editing ? (
        <>
          <SelectionMenu
            triggerAriaLabel="Add widget"
            triggerLabel={
              <>
                <Plus />
                Add widget
              </>
            }
            options={availableKinds}
            selectedIds={[]}
            multiSelect={false}
            onToggle={add}
            disabled={!availableKinds.length || applying}
          />
          <DashboardDisplaySettings
            mode={mode}
            disabled={applying}
            onModeChange={(nextMode) => {
              setSelectedId(null);
              setDraft({ mode: nextMode, widgets: compactWidgets(widgets, nextMode) });
            }}
          />
          {saveError && (
            <p className="pstdio-widget-dashboard-error" role="alert">
              {saveError}
            </p>
          )}
          <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", marginLeft: "auto" }}>
            <Button onClick={finishEditing} disabled={applying}>
              Cancel
            </Button>
            <Button ref={applyButton} data-variant="primary" onClick={apply} disabled={applying}>
              {saveError ? "Retry" : "Apply"}
            </Button>
          </div>
        </>
      ) : (
        onChange && (
          <Button ref={editButton} onClick={startEditing}>
            <Pencil />
            Edit dashboard
          </Button>
        )
      )}
    </fieldset>
  );
  return (
    <div ref={container} className="pstdio-widget-dashboard">
      {renderToolbar ? (
        renderToolbar(controls)
      ) : (
        <div className="pstdio-widget-dashboard-toolbar">
          <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", minWidth: 0 }}>
            <LayoutDashboard aria-hidden />
            <h1 className="pstdio-widget-dashboard-heading">{title}</h1>
            {editing && <span className="pstdio-widget-dashboard-editing">Editing</span>}
          </div>
          {controls}
        </div>
      )}
      <div className="pstdio-widget-dashboard-body">
        <ScrollArea className="pstdio-widget-scroll">
          <ScrollAreaViewport>
            <ScrollAreaContent>
              {(widgets.length > 0 || hiddenWidgets.length > 0) && (
                <DashboardGrid
                  widgets={widgets}
                  hiddenWidgets={hiddenWidgets}
                  originalCustomSources={editing ? originalCustomSources : null}
                  sources={sources}
                  editing={editing && !applying}
                  mode={mode}
                  selectedId={selectedId}
                  onChange={(next) => {
                    setDraft({ ...definition, widgets: next });
                    setAnnouncement("Dashboard layout updated.");
                  }}
                  onConfigure={setSelectedId}
                  onWidgetChange={(updated) =>
                    setDraft({
                      ...definition,
                      widgets: widgets.map((widget) =>
                        widget.id === updated.id ? { ...updated, layout: widget.layout } : widget,
                      ),
                    })
                  }
                  onRemove={remove}
                  onGestureStart={() => setSelectedId(null)}
                />
              )}
              {!widgets.length && <p className="pstdio-widget-dashboard-empty">No widgets</p>}
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar orientation="vertical">
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
      </div>
      <span data-slot="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
