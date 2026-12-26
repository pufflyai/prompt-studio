import { type CollisionDetection, pointerWithin } from "@dnd-kit/core";

/** A tab under the pointer wins over the panel edge behind it. */
export const tabHeaderDropCollisions = (args: Parameters<CollisionDetection>[0]) => {
  const pointer = args.pointerCoordinates;
  if (!pointer) return [];
  const host = document
    .elementsFromPoint(pointer.x, pointer.y)
    .map((element) => element.closest("[data-workbench-panel]"))
    .find((panel) => panel && !panel.closest("[inert]"));
  const owner = host?.getAttribute("data-workbench-panel");
  const tabs = args.droppableContainers.filter((container) => {
    const node = container.node.current;
    return (
      container.data.current?.widgetId &&
      (!owner || container.data.current.region === owner) &&
      container.id !== args.active.id &&
      node?.getClientRects().length &&
      !node.closest("[inert]")
    );
  });
  return pointerWithin({ ...args, droppableContainers: tabs });
};

export const tabEdgeDropCollisions = (args: Parameters<CollisionDetection>[0]) => {
  const pointer = args.pointerCoordinates;
  if (!pointer) return [];
  return args.droppableContainers
    .filter((container) => container.data.current?.panelPosition)
    .flatMap((container) => {
      const { region, panelPosition: edge } = container.data.current!;
      const node = container.node.current;
      const frame = node?.closest(`[data-workbench-panel-drop-frame="${region}"]`);
      if (!node || !frame) return [];
      const rect = frame.getBoundingClientRect();
      if (pointer.x < rect.left || pointer.x > rect.right || pointer.y < rect.top || pointer.y > rect.bottom) return [];
      const distances = {
        left: pointer.x - rect.left,
        right: rect.right - pointer.x,
        top: pointer.y - rect.top,
        bottom: rect.bottom - pointer.y,
      };
      const vertical = edge === "left" || edge === "right";
      const hit = node.getBoundingClientRect();
      const distance = distances[edge as keyof typeof distances];
      if (distance > (vertical ? hit.width : hit.height)) return [];
      return [{ id: container.id, data: { droppableContainer: container, value: distance } }];
    })
    .sort((a, b) => a.data.value - b.data.value)
    .slice(0, 1);
};
