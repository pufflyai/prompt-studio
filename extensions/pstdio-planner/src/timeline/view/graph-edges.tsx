// Draw dependency edges from each dependency card to the card that waits on it.
import type { PlanRow } from "../contracts";
import { edgePath, type NodeBox } from "./edge-path";
import { graphLayers } from "./graph-layers";

interface GraphEdgesProps {
  rows: PlanRow[];
  positions: Map<string, NodeBox>;
  width: number;
  height: number;
  selectedId?: string;
  relatedIds: Set<string>;
}

export function GraphEdges(props: GraphEdgesProps) {
  const { rows, positions, width, height, selectedId, relatedIds } = props;
  const edges = rows.flatMap((row) =>
    row.dependsOn.flatMap((dependency) => {
      const from = positions.get(dependency.id);
      const to = positions.get(row.id);
      return from && to
        ? [
            {
              key: `${dependency.id}-${row.id}`,
              done: dependency.done,
              related: relatedIds.has(row.id) && relatedIds.has(dependency.id),
              ...edgePath(from, to),
            },
          ]
        : [];
    }),
  );

  const layers = [
    { key: "background", zIndex: graphLayers.arrows, edges: edges.filter((edge) => !selectedId || !edge.related) },
    {
      key: "hierarchy",
      zIndex: graphLayers.hierarchyArrows,
      edges: selectedId ? edges.filter((edge) => edge.related) : [],
    },
  ];
  return (
    <>
      {layers.map((layer) => (
        <svg
          aria-hidden="true"
          key={layer.key}
          data-edge-layer={layer.key}
          width={width}
          height={height}
          style={{ position: "absolute", inset: "0 auto auto 0", pointerEvents: "none", zIndex: layer.zIndex }}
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
  const color = edge.upward
    ? "var(--pstdio-fg-warning, var(--ui-destructive))"
    : "var(--pstdio-fg-disabled, var(--ui-muted-foreground))";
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
