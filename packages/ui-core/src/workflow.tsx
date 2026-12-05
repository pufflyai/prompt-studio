import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { IconButtonTooltip } from "./components/icon-button";
import {
  CanvasDraftWire,
  CanvasItem,
  CanvasPort,
  CanvasViewport,
  CanvasWire,
  canvasBounds,
} from "./recipes/canvas/viewport";
import {
  canConnectWorkflow,
  type WorkflowConnection,
  type WorkflowNode,
  workflowPlan,
} from "./recipes/canvas/workflow-plan";

export {
  canConnectWorkflow,
  type WorkflowConnection,
  type WorkflowNode,
  workflowPlan,
} from "./recipes/canvas/workflow-plan";

const nodeWidth = 144;
const nodeHeight = 68;
export const WorkflowEditor = ({
  nodes,
  connections,
  onChange,
  onNodesChange,
  onStep,
}: {
  nodes: readonly WorkflowNode[];
  connections: readonly WorkflowConnection[];
  onChange: (connections: WorkflowConnection[]) => void;
  onNodesChange?: (nodes: WorkflowNode[]) => void;
  onStep?: (step: WorkflowNode) => void | Promise<void>;
}) => {
  const [done, setDone] = useState<string[]>([]);
  const [lastRunSize, setLastRunSize] = useState<number>();
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<string>();
  const [error, setError] = useState("");
  const pendingStatusFor = (id: string) => (current === id ? "running" : "pending");
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const nodeOf = (port: string) => port.slice(0, port.lastIndexOf(":"));
  const positions = Object.fromEntries(nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
  const plan = workflowPlan(nodes, connections);
  const pointOf = (port: string, positionOf: (id: string) => { x: number; y: number } | undefined) => {
    const node = positionOf(nodeOf(port));
    return node && { x: node.x + (port.endsWith(":out") ? nodeWidth : 0), y: node.y + nodeHeight / 2 };
  };
  const canConnect = (from: string, to: string) =>
    !running &&
    from.endsWith(":out") &&
    to.endsWith(":in") &&
    canConnectWorkflow(nodes, connections, nodeOf(from), nodeOf(to));
  const run = async () => {
    if (running) return;
    setDone([]);
    setError("");
    setLastRunSize(plan?.length ?? 0);
    if (!plan?.length) {
      setError(plan ? "Add a trigger to run the workflow." : "Remove the cycle before running the workflow.");
      return;
    }
    setRunning(true);
    try {
      for (const node of plan) {
        setCurrent(node.id);
        await onStep?.(node);
        setDone((previous) => [...previous, node.id]);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setCurrent(undefined);
      setRunning(false);
    }
  };
  return (
    <div className="pstdio-workflow">
      <header className="pstdio-diagram-actions">
        <Button data-variant="solid" disabled={running} onClick={() => void run()}>
          {running ? "Running…" : "Run workflow"}
        </Button>
        <span role="status">
          {done.length} of {lastRunSize ?? plan?.length ?? 0} steps completed
        </span>
      </header>
      <CanvasViewport
        label="Workflow graph"
        positions={positions}
        fitBounds={canvasBounds(nodes.map((node) => ({ ...node, width: nodeWidth, height: nodeHeight })))}
        itemLabel={(id) => byId.get(id)?.title}
        onMove={
          onNodesChange ? (next) => onNodesChange(nodes.map((node) => ({ ...node, ...next[node.id] }))) : undefined
        }
        pointOf={pointOf}
        canConnect={canConnect}
        onConnect={(from, to) => {
          if (!canConnect(from, to)) return false;
          onChange([...connections, { from: nodeOf(from), to: nodeOf(to) }]);
          return true;
        }}
      >
        {() => (
          <>
            <svg className="pstdio-workflow-wires" aria-hidden="true">
              {connections.map(({ from, to }) => (
                <CanvasWire
                  value={JSON.stringify([from, to])}
                  key={JSON.stringify([from, to])}
                  from={`${from}:out`}
                  to={`${to}:in`}
                />
              ))}
              <CanvasDraftWire />
            </svg>
            {nodes.map(({ id, title, kind }) => (
              <CanvasItem
                key={id}
                value={id}
                className="pstdio-workflow-node"
                data-status={done.includes(id) ? "done" : pendingStatusFor(id)}
                data-movable={Boolean(onNodesChange) || undefined}
                tabIndex={onNodesChange ? 0 : undefined}
                aria-label={onNodesChange ? `Move ${title}` : undefined}
                aria-keyshortcuts={onNodesChange ? "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight" : undefined}
                role="group"
                style={{ width: nodeWidth, height: nodeHeight }}
              >
                <span>{kind}</span>
                <strong>{title}</strong>
                {kind !== "trigger" && (
                  <IconButtonTooltip label={`Input for ${title}`}>
                    <CanvasPort type="button" value={`${id}:in`} className="pstdio-workflow-input" tabIndex={-1} />
                  </IconButtonTooltip>
                )}
                <IconButtonTooltip label={`Connect from ${title}`}>
                  <CanvasPort type="button" value={`${id}:out`} className="pstdio-workflow-output" disabled={running} />
                </IconButtonTooltip>
              </CanvasItem>
            ))}
          </>
        )}
      </CanvasViewport>
      <p className="pstdio-diagram-hint">
        Drag a step to move it. Drag between ports to connect steps, or use Enter and the arrow keys on an output port.
      </p>
      {error && <p role="alert">{error}</p>}
      {connections.length > 0 && (
        <ul aria-label="Workflow connections">
          {connections.map(({ from, to }, index) => (
            <li key={JSON.stringify([from, to, index])}>
              {byId.get(from)?.title ?? from} → {byId.get(to)?.title ?? to}
              <Button
                disabled={running}
                onClick={() => onChange(connections.filter((_, position) => position !== index))}
                aria-label={`Remove connection from ${byId.get(from)?.title ?? from} to ${byId.get(to)?.title ?? to}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
