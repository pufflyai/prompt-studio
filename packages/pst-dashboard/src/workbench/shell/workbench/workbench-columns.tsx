import { Box, Flex } from "@chakra-ui/react";
import { ResizableSplitLayout } from "@pstdio/ui";
import { type ComponentProps, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { WorkbenchCore } from "../../model";
import type { WorkbenchColumn } from "../../model/registries/layout/panel-positions";
import { movePanelHost } from "../region/move-panel-host";
import { WorkbenchPanelDropFrame } from "../region/panel-drop-frame";
import { useWorkbenchArrangement } from "./use-workbench-arrangement";
import { WorkbenchKeyboardFrame } from "./workbench-keyboard-frame";

export type WorkbenchColumnSplit = Omit<
  ComponentProps<typeof ResizableSplitLayout>,
  "resizablePanel" | "contentPanel" | "resizableSide"
>;

const createColumnHost = () => {
  if (typeof document === "undefined") return null;
  const host = document.createElement("div");
  host.style.display = "contents";
  return host;
};

/** Holds a column's live content. The content outlives the slot when the columns nest the other way around. */
const ColumnSlot = (props: {
  column: WorkbenchColumn;
  host: HTMLDivElement | null;
  parking: RefObject<HTMLDivElement | null>;
}) => {
  const { column, host, parking } = props;
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!host) return;
    const parked = parking.current;
    movePanelHost(host, slot.current);
    return () => movePanelHost(host, parked);
  }, [host, parking]);
  return <Flex ref={slot} data-workbench-column={column} direction="column" flex="1" h="full" minH="0" minW="0" />;
};

interface WorkbenchColumnsProps {
  workbench: WorkbenchCore;
  content: Record<WorkbenchColumn, ReactNode>;
  splits: Record<"sidenav" | "side", WorkbenchColumnSplit>;
}

/** Navigation, Main and Side in the order the user chose. Reordering moves them without reloading a view. */
export const WorkbenchColumns = (props: WorkbenchColumnsProps) => {
  const { workbench, content, splits } = props;
  const arrangement = useWorkbenchArrangement(workbench);
  const parking = useRef<HTMLDivElement>(null);
  const [hosts] = useState(() => ({
    sidenav: createColumnHost(),
    main: createColumnHost(),
    side: createColumnHost(),
  }));
  const outer = arrangement.side === arrangement.sidenav ? arrangement.outer : "sidenav";
  const inner = outer === "side" ? "sidenav" : "side";
  const slot = (column: WorkbenchColumn) => <ColumnSlot column={column} host={hosts[column]} parking={parking} />;
  const split = (region: "sidenav" | "side", contentPanel: ReactNode) => (
    // Each nesting gets its own splits, so one panel never animates from the other's size.
    <WorkbenchPanelDropFrame key={outer} workbench={workbench} region={region}>
      <ResizableSplitLayout
        flex="1"
        minH="0"
        minW="0"
        {...splits[region]}
        resizableSide={arrangement[region]}
        resizablePanel={slot(region)}
        contentPanel={contentPanel}
      />
    </WorkbenchPanelDropFrame>
  );

  return (
    <WorkbenchKeyboardFrame>
      {/* Comes first, so it is connected before any slot needs it. */}
      <Box ref={parking} aria-hidden position="absolute" inset="0" visibility="hidden" pointerEvents="none" />
      {split(outer, split(inner, slot("main")))}
      {(["sidenav", "main", "side"] as const).map(
        (column) => hosts[column] && createPortal(content[column], hosts[column], column),
      )}
    </WorkbenchKeyboardFrame>
  );
};
