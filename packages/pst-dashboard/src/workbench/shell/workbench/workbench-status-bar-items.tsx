import { Box } from "@chakra-ui/react";
import {
  type CollisionDetection,
  DndContext,
  type DragOverEvent,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { holdInLane, Portal, ReorderSettle, ScrollArea, slideWithin, UiScopeActivity } from "@pstdio/ui";
import { useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchStatusBarPosition, WorkbenchStatusBarSlot } from "../../model";
import { useRetainedViewPlacements } from "../region/use-retained-view-placements";
import { useWorkbenchActiveModeId } from "../shared/use-workbench-location-resource";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { StatusBarItem } from "./status-bar-item";
import { type StatusBarDrop, statusBarSlots, useStatusBarLayout } from "./status-bar-layout";
import { useStatusBarChrome } from "./use-status-bar-chrome";

// The widget stays on the bar, so its place follows the pointer even when that drifts above the bar.
const statusBarCollisions = (bar: Element | null, args: Parameters<CollisionDetection>[0]) => {
  const { droppableRects } = args;
  if (!args.pointerCoordinates || !bar) return [];
  const { left, right, top, height } = bar.getBoundingClientRect();
  const middle = top + height / 2;
  // The zones exclude their far edge, so stay just inside it.
  const lane = { left, right: right - 1, top: middle, bottom: middle };
  const pointerCoordinates = holdInLane(args.pointerCoordinates, lane);
  const collisions = pointerWithin({ ...args, pointerCoordinates });
  const area = collisions.find((entry) => !entry.data?.droppableContainer.data.current?.itemId);
  const slot = area?.data?.droppableContainer.data.current?.slot;
  const collision =
    collisions.find((entry) => {
      const data = entry.data?.droppableContainer.data.current;
      return data?.itemId && data.slot === slot;
    }) ?? area;
  const target = collision?.data?.droppableContainer.data.current as
    | { slot: WorkbenchStatusBarSlot; itemId?: string }
    | undefined;
  if (!collision || !target) return [];
  const rect = droppableRects.get(collision.id)!;
  const drop = {
    slot: target.slot,
    id: target.itemId,
    edge: pointerCoordinates.x < rect.left + rect.width / 2 ? "before" : "after",
  } satisfies StatusBarDrop;
  return [{ ...collision, data: { ...collision.data, drop } }];
};

const resolveDrop = (event: DragOverEvent) => event.collisions?.[0]?.data?.drop as StatusBarDrop | undefined;

const StatusBarDropSlot = (props: { slot: WorkbenchStatusBarSlot; left: number; width: number }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { slot } = props;
  const target = useDroppable({ id: `status-slot:${slot}`, data: { slot } });
  return (
    <Box
      ref={target.setNodeRef}
      data-status-bar-drop-slot={slot}
      aria-label={translate(
        { leading: "statusAlignedLeft", center: "statusAlignedCenter", trailing: "statusAlignedRight" }[slot],
      )}
      position="absolute"
      top="0"
      bottom="0"
      left={`${props.left}px`}
      width={`${props.width}px`}
      pointerEvents="none"
    />
  );
};

export const WorkbenchStatusBarItems = (props: {
  workbench: WorkbenchCore;
  visible?: boolean;
  chrome?: string | false;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, visible = true, chrome } = props;
  useWorkbenchStore(workbench.statusBar.store, (state) => state);
  const activeModeId = useWorkbenchActiveModeId(workbench);
  const chromeItem = useStatusBarChrome(workbench, activeModeId, chrome);
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const context = JSON.stringify([projectId, activeModeId, visible]);
  const origin = useRef<string | undefined>(undefined);
  const visibleItems = workbench.statusBar.listVisibleItems();
  const items =
    activeModeId === workbench.modes.getActiveModeId()
      ? visibleItems.filter((item) => item.system || chrome === undefined || item.id === chromeItem)
      : [];
  const placements = useRetainedViewPlacements(
    workbench,
    items.map((item) => ({
      widgetId: item.id,
      contributionId: item.viewId,
      viewId: item.viewId,
      title: workbench.views.getView(item.viewId)?.title,
      closable: false,
    })),
  );
  const [activeId, setActiveId] = useState<string>();
  const [drop, setDrop] = useState<StatusBarDrop>();
  const layout = useStatusBarLayout(items, activeId, drop);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 5 } }),
  );
  const finish = () => {
    origin.current = undefined;
    setActiveId(undefined);
    setDrop(undefined);
  };
  return (
    <DndContext
      sensors={sensors}
      accessibility={{
        screenReaderInstructions: {
          draggable: translate("statusReorderHelp"),
        },
      }}
      modifiers={[slideWithin(layout.viewport)]}
      collisionDetection={(args) => statusBarCollisions(layout.viewport.current, args)}
      cancelDrop={() => origin.current !== context}
      onDragStart={(event) => {
        origin.current = context;
        setActiveId(String(event.active.id));
      }}
      onDragOver={(event) => setDrop(origin.current === context ? resolveDrop(event) : undefined)}
      onDragMove={(event) => setDrop(origin.current === context ? resolveDrop(event) : undefined)}
      onDragCancel={finish}
      onDragEnd={(event) => {
        const target = resolveDrop(event);
        finish();
        if (target && target.id !== event.active.id) {
          let position: WorkbenchStatusBarPosition | undefined;
          if (target.id) position = target.edge === "before" ? { beforeItemId: target.id } : { afterItemId: target.id };
          workbench.statusBar.moveItem(String(event.active.id), target.slot, position);
        }
      }}
    >
      <ReorderSettle />
      <ScrollArea
        flex="1"
        minW="0"
        h="full"
        viewportRef={layout.viewport}
        showVerticalScrollbar={false}
        showHorizontalScrollbar
        contentProps={{ h: "full" }}
      >
        {/* Bound auto-scroll to the measured bar. A dragged widget must not extend the scroll range. */}
        <Box
          ref={layout.root}
          data-status-bar-items
          overflow={activeId ? "clip" : undefined}
          position="relative"
          w={`${layout.width}px`}
          h="full"
          gap="2xs"
        >
          {statusBarSlots.map((slot, index) => (
            <StatusBarDropSlot
              left={layout.boundaries[index]!}
              width={layout.boundaries[index + 1]! - layout.boundaries[index]!}
              key={slot}
              slot={slot}
            />
          ))}
          {placements.map((placement) => (
            <UiScopeActivity
              key={placement.widgetId}
              active={visible && items.some((item) => item.id === placement.widgetId)}
            >
              <StatusBarItem
                key={placement.widgetId}
                {...{ workbench, placement, items, visible, activeId }}
                left={layout.offsets[placement.widgetId] ?? 0}
                previewLeft={layout.preview?.offsets[placement.widgetId]}
              />
            </UiScopeActivity>
          ))}
        </Box>
      </ScrollArea>
      {activeId ? (
        <Portal>
          <Box position="fixed" inset="0" zIndex="overlay" layerStyle="panelDragging" />
        </Portal>
      ) : null}
    </DndContext>
  );
};
