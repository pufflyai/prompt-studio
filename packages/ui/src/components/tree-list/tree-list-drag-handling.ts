import {
  type CollisionDetection,
  closestCenter,
  type DragEndEvent,
  type DragMoveEvent,
  pointerWithin,
} from "@dnd-kit/core";
import type { TreeListSection } from "./tree-list.types";
import { computeDropResult, resolveDropTarget } from "./tree-list-drop";
import {
  canDropOnTreeListTarget,
  fromSectionDragId,
  isGapDragId,
  isSectionDragId,
  type TreeListMovePolicy,
  toSectionDragId,
} from "./tree-list-reorder";

// Rows win over section gaps, and gaps over the section boxes that contain them.
const targetRank = (id: string) => {
  if (isSectionDragId(id)) return 2;
  if (isGapDragId(id)) return 1;
  return 0;
};

// A group lands beside the whole of another group, including the rows below its header.
const groupCollision = (
  args: Parameters<CollisionDetection>[0],
  sections: TreeListSection[],
  valid: (collision: { id: string | number }) => boolean,
) => {
  const y = args.pointerCoordinates?.y ?? args.collisionRect.top + args.collisionRect.height / 2;
  const containers = new Map(args.droppableContainers.map((container) => [container.id, container]));
  let nearest: { id: string; distance: number; rect: { top: number; height: number } } | undefined;
  for (const section of sections) {
    const id = toSectionDragId(section.id);
    if (!valid({ id })) continue;
    const box = containers.get(id)?.node.current;
    const rects = [id, ...section.nodes.map((node) => node.id)].flatMap((key) => {
      // A box around the whole group already counts its rows, and knows which are folded away.
      if (key !== id && box?.contains(containers.get(key)?.node.current ?? null)) return [];
      return args.droppableRects.get(key) ?? [];
    });
    if (!rects.length) continue;
    const top = Math.min(...rects.map((rect) => rect.top));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    const distance = Math.max(top - y, y - bottom, 0);
    if (!nearest || distance < nearest.distance) nearest = { id, distance, rect: { top, height: bottom - top } };
  }
  return nearest ? [{ id: nearest.id, data: { rect: nearest.rect } }] : [];
};

export const treeListCollisionDetection =
  (sections: TreeListSection[], canMove?: TreeListMovePolicy): CollisionDetection =>
  (args) => {
    const activeId = String(args.active.id);
    const valid = (collision: { id: string | number }) =>
      canDropOnTreeListTarget(sections, activeId, String(collision.id), canMove);
    if (isSectionDragId(activeId)) return groupCollision(args, sections, valid);
    // The pointer's x is pinned to the dragged item's column, so only vertical movement picks a target.
    const pointerCoordinates = args.pointerCoordinates && {
      x: args.collisionRect.left + args.collisionRect.width / 2,
      y: args.pointerCoordinates.y,
    };
    const candidates = pointerCoordinates ? pointerWithin({ ...args, pointerCoordinates }) : [];
    if (!candidates.length) return closestCenter(args).filter(valid);
    // Virtual rows outside their scroll viewport can overlap another tree's drop zone.
    // Only the visible element under the pointer can receive an in-bounds drop.
    const document = args.droppableContainers.find((container) => container.node.current)?.node.current?.ownerDocument;
    const hit = pointerCoordinates && document?.elementFromPoint(pointerCoordinates.x, pointerCoordinates.y);
    const within = hit
      ? candidates.filter(({ id }) =>
          args.droppableContainers.find((container) => container.id === id)?.node.current?.contains(hit),
        )
      : candidates;
    // A fixed row must not redirect a node drag to its enclosing section or a nearby row.
    const rows = within.filter(({ id }) => targetRank(String(id)) === 0);
    if (rows.length) return rows.filter(valid);
    return within.filter(valid).sort((left, right) => targetRank(String(left.id)) - targetRank(String(right.id)));
  };

// The live pointer is where the drag started plus how far it moved.
const dragPointerY = (activatorEvent: Event | null, deltaY: number) =>
  (activatorEvent instanceof MouseEvent ? activatorEvent.clientY : 0) + deltaY;

export const dropTargetFor = ({ active, over, collisions, activatorEvent, delta }: DragMoveEvent | DragEndEvent) => {
  if (!over) return null;
  const rect: { top: number; height: number } = collisions?.[0]?.data?.rect ?? over.rect;
  return resolveDropTarget(
    String(active.id),
    String(over.id),
    dragPointerY(activatorEvent, delta.y) < rect.top + rect.height / 2,
    over.data.current?.nextSectionId as string | undefined,
  );
};

const createLooseSectionId = () => `tree-list-loose:${crypto.randomUUID()}`;

interface TreeListDropHandlerInput {
  sections: TreeListSection[];
  canMove?: TreeListMovePolicy;
  onReorderSections?: (nextSectionIds: string[], sourceSectionId: string, destinationSectionId: string) => void;
  onReorderNodes?: (sectionId: string, nextNodeIds: string[]) => void;
}

export const createTreeListDropHandler = (input: TreeListDropHandlerInput) => (event: DragEndEvent) => {
  const activeId = String(event.active.id);
  const target = dropTargetFor(event);
  if (!target) return;
  const result = computeDropResult(input.sections, activeId, target, input.canMove, createLooseSectionId());
  if (!result) return;
  if (result.kind === "section") {
    input.onReorderSections?.(result.nextSectionIds, fromSectionDragId(activeId), target.id);
    return;
  }
  // A new bare run takes the slot of the group it sits behind.
  const loose = result.looseSection;
  if (loose) input.onReorderSections?.(loose.nextSectionIds, loose.id, loose.afterSectionId);
  for (const [sectionId, nextNodeIds] of Object.entries(result.orders)) input.onReorderNodes?.(sectionId, nextNodeIds);
};
