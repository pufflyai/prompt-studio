export interface WorkflowConnection {
  from: string;
  to: string;
}
export interface WorkflowNode {
  id: string;
  title: string;
  kind: "trigger" | "tool" | "model" | "action";
  x: number;
  y: number;
}

export const workflowPlan = (nodes: readonly WorkflowNode[], connections: readonly WorkflowConnection[]) => {
  const known = new Map(nodes.map((node) => [node.id, node]));
  const incoming = new Map(nodes.map(({ id }) => [id, 0]));
  const outbound = new Map<string, string[]>();
  for (const { from, to } of connections) {
    if (!known.has(from) || !known.has(to)) continue;
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
    const targets = outbound.get(from) ?? [];
    targets.push(to);
    outbound.set(from, targets);
  }
  const queue = nodes.filter(({ id }) => incoming.get(id) === 0);
  const reachable = new Set(nodes.filter(({ kind }) => kind === "trigger").map(({ id }) => id));
  for (const node of queue) {
    for (const target of outbound.get(node.id) ?? []) {
      if (reachable.has(node.id)) reachable.add(target);
      const remaining = (incoming.get(target) ?? 0) - 1;
      incoming.set(target, remaining);
      if (remaining === 0) queue.push(known.get(target)!);
    }
  }
  return queue.length === nodes.length ? queue.filter(({ id }) => reachable.has(id)) : null;
};

export const canConnectWorkflow = (
  nodes: readonly WorkflowNode[],
  edges: readonly WorkflowConnection[],
  from: string,
  to: string,
) =>
  from !== to &&
  nodes.some((node) => node.id === from) &&
  nodes.some((node) => node.id === to && node.kind !== "trigger") &&
  !edges.some((edge) => edge.from === from && edge.to === to) &&
  workflowPlan(nodes, [...edges, { from, to }]) !== null;
