import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Textarea } from "@ui-sdk/react/textarea";
import { Settings2, Trash2 } from "lucide-react";
import { useId, useRef } from "react";
import { DisplayMenuSelect } from "@/components/kanban-renderer/display-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import { PortalContainerContext } from "@/utils/portal-container";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import {
  type DashboardDataSource,
  type DashboardWidget,
  sourcesForKind,
  widgetKinds,
  widgetLabel,
} from "./dashboard-types";
import { WidgetColors } from "./dashboard-widget-colors";

interface WidgetSettingsProps {
  widget: DashboardWidget;
  sources: DashboardDataSource[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (widget: DashboardWidget) => void;
  onRemove: () => void;
}

export function WidgetSettings(props: WidgetSettingsProps) {
  const { widget, sources, open, onOpenChange, onChange, onRemove } = props;
  const titleId = useId();
  const descriptionId = useId();
  const container = useUiPortalContainer();
  const scope = useScopedOpen({ open, onOpenChange: (details: { open: boolean }) => onOpenChange(details.open) });
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const source = sources.find(({ id }) => id === widget.source);
  const availableSources = sourcesForKind(sources, widget.kind);
  return (
    <Popover
      container={container ?? globalThis.document?.body}
      open={scope.open}
      onOpenChange={(open) => scope.onOpenChange?.({ open })}
    >
      <Tooltip content="Widget settings">
        <PopoverTrigger
          aria-label={`Configure ${widgetLabel(widget, source?.name)}`}
          data-configure-widget={widget.id}
          render={<Button data-size="2xs" data-variant="ghost" />}
        >
          <Settings2 data-pstdio-icon="base" aria-hidden />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent className="pstdio-widget-settings" align="end" initialFocus={() => input.current} ref={popup}>
        <header className="pstdio-widget-settings-header">
          <Settings2 data-pstdio-icon="base" aria-hidden />
          <PopoverTitle>Widget settings</PopoverTitle>
        </header>
        <PortalContainerContext value={popup}>
          <ScrollArea className="pstdio-widget-scroll">
            <ScrollAreaViewport>
              <ScrollAreaContent>
                <div
                  className="pstdio-stack"
                  style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)" }}
                >
                  <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
                    <label htmlFor={titleId}>Title</label>
                    <Input
                      ref={input}
                      id={titleId}
                      value={widget.title}
                      placeholder={widget.kind === "custom" ? source?.name : undefined}
                      onChange={(event) => onChange({ ...widget, title: event.target.value })}
                    />
                  </div>
                  <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
                    <label htmlFor={descriptionId}>Description</label>
                    <Textarea
                      id={descriptionId}
                      rows={2}
                      value={
                        widget.description ?? (widget.kind === "metric" ? source?.metric?.description : undefined) ?? ""
                      }
                      onChange={(event) => onChange({ ...widget, description: event.target.value })}
                    />
                  </div>
                  <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
                    <DisplayMenuSelect
                      label="Type"
                      value={widget.kind}
                      options={widgetKinds
                        .filter(({ id }) => id === widget.kind || sourcesForKind(sources, id).length > 0)
                        .map(({ id, name }) => ({ value: id, label: name }))}
                      onSelect={(value) => {
                        const kind = value as DashboardWidget["kind"];
                        const options = sourcesForKind(sources, kind);
                        const next = options.find(({ id }) => id === widget.source) ?? options[0];
                        if (next) onChange({ ...widget, kind, source: next.id });
                      }}
                    />
                    <DisplayMenuSelect
                      label="Data"
                      value={widget.source}
                      disabled={!availableSources.some(({ id }) => id !== widget.source)}
                      options={availableSources.map(({ id, name }) => ({ value: id, label: name }))}
                      onSelect={(id) => {
                        if (id === widget.source) return;
                        const next = availableSources.find(({ id: sourceId }) => sourceId === id);
                        const defaults = source?.customWidgetDefaults;
                        const nextDefaults = next?.customWidgetDefaults;
                        if (widget.kind !== "custom" || (!defaults && !nextDefaults)) {
                          onChange({ ...widget, source: id });
                          return;
                        }
                        onChange({
                          ...widget,
                          source: id,
                          title: widget.title === (defaults?.title ?? "") ? (nextDefaults?.title ?? "") : widget.title,
                          description:
                            widget.description === defaults?.description
                              ? nextDefaults?.description
                              : widget.description,
                        });
                      }}
                    />
                  </div>
                  <WidgetColors
                    key={`${widget.kind}:${widget.source}`}
                    widget={widget}
                    source={source}
                    onChange={onChange}
                  />
                </div>
              </ScrollAreaContent>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar orientation="vertical">
              <ScrollAreaThumb />
            </ScrollAreaScrollbar>
          </ScrollArea>
        </PortalContainerContext>
        <footer className="pstdio-widget-settings-footer">
          <Button data-variant="destructive-ghost" onClick={onRemove}>
            <Trash2 data-pstdio-icon="base" aria-hidden />
            Remove widget
          </Button>
        </footer>
      </PopoverContent>
    </Popover>
  );
}
