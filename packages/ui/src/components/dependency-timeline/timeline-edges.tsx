// Draw dependency edges from each dependency card to the card that waits on it.
import type { TimelineItem } from "./dependency-timeline.types";
import { edgePath, type NodeBox } from "./edge-path";
import { timelineLayers } from "./timeline-layers";
import { edgeIntersectsWindow } from "./timeline-window";

interface TimelineEdgesProps {
  items: TimelineItem[];
  positions: Map<string, NodeBox>;
  width: number;
  height: number;
  selectedId?: string;
  bounds: NodeBox;
}

export function TimelineEdges(props: TimelineEdgesProps) {
  const { items, positions, width, height, selectedId, bounds } = props;
  const relatedIds = new Set(items.filter(({ related }) => related).map(({ id }) => id));
  const edges = items.flatMap((row) =>
    row.dependencies.flatMap((dependency) => {
      const from = positions.get(dependency.id);
      const to = positions.get(row.id);
      return from && to && edgeIntersectsWindow(from, to, bounds)
        ? [
            {
              key: `${dependency.id}-${row.id}`,
              done: Boolean(dependency.done),
              related: relatedIds.has(row.id) && relatedIds.has(dependency.id),
              ...edgePath(from, to),
            },
          ]
        : [];
    }),
  );

  const layers = [
    { key: "background", zIndex: timelineLayers.arrows, edges: edges.filter((edge) => !selectedId || !edge.related) },
    {
      key: "hierarchy",
      zIndex: timelineLayers.hierarchyArrows,
      edges: selectedId ? edges.filter((edge) => edge.related) : [],
    },
  ];
  return (
    <>
      {layers.map((layer) => (
        <svg
          key={layer.key}
          data-edge-layer={layer.key}
          width={width}
          height={height}
          style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none", zIndex: layer.zIndex }}
          aria-hidden="true"
        >
          {layer.edges.map((edge) => (
            <DependencyEdge key={edge.key} edge={edge} selected={!!selectedId} />
          ))}
        </svg>
      ))}
    </>
  );
}

function DependencyEdge(props: {
  edge: ReturnType<typeof edgePath> & { related: boolean; done: boolean };
  selected: boolean;
}) {
  const { edge, selected } = props;
  const color = edge.upward ? "var(--pstdio-fg-warning)" : "var(--pstdio-fg-disabled)";
  const strong = edge.related ? "var(--ui-foreground)" : color;
  return (
    <g opacity={selected && !edge.related ? 0.2 : 1}>
      <path
        d={edge.path}
        fill="none"
        stroke={edge.related && !edge.upward ? strong : color}
        strokeWidth={edge.related ? 2 : 1.25}
        strokeDasharray={edge.upward || edge.done ? "4 4" : undefined}
      />
      <path d={edge.head} fill="none" stroke={edge.related && !edge.upward ? strong : color} strokeWidth={1.5} />
    </g>
  );
}
