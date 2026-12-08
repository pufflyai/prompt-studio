/** @jsxImportSource @emotion/react */
import { StatusWidget, type StatusWidgetProps } from "../../components/status-widget";
import { useTreeFlow } from "../navigation/use-tree-flow";

export interface StatusWidgetEntry extends StatusWidgetProps {
  id: string;
}

export const StatusWidgetStrip = ({
  widgets,
  onReorder,
  label = "Status widgets",
}: {
  widgets: readonly StatusWidgetEntry[];
  onReorder?: (order: readonly string[]) => void;
  label?: string;
}) => {
  const entries = new Map(widgets.map(({ id, ...widget }) => [id, widget]));
  const flow = useTreeFlow<HTMLFieldSetElement>(
    widgets.map(({ id }) => id),
    (id) => entries.get(id)?.label ?? id,
    true,
    {
      axis: "x",
      onReorder,
    },
  );
  return (
    <fieldset
      ref={flow.list}
      aria-label={label}
      css={{
        display: "flex",
        minInlineSize: 0,
        border: 0,
        margin: 0,
        padding: 0,
        alignItems: "center",
        flex: "0 1 auto",
        overflowX: "auto",
        scrollbarWidth: "none",
        gap: "var(--pstdio-space-xs)",
        "& [data-navigation-item]": { flex: "none", touchAction: "pan-y" },
        "& [data-slot=popover-trigger]": { cursor: "pointer" },
        "&:has([data-navigation-dragging]) [data-slot=popover-trigger]": { cursor: "grabbing" },
        "& [data-navigation-dragging]": { opacity: 0.3 },
      }}
    >
      {flow.order.map((id) => {
        const widget = entries.get(id);
        return (
          widget && (
            <div key={id} {...flow.itemProps(id)}>
              <StatusWidget {...widget} keyShortcuts="Alt+ArrowLeft Alt+ArrowRight" />
            </div>
          )
        );
      })}
      <span role="status" data-slot="visually-hidden">
        {flow.announcement}
      </span>
    </fieldset>
  );
};
