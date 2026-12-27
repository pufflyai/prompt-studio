import { Box } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { type AnimationEvent, type ReactNode, type RefObject, useDeferredValue } from "react";
import type { SidenavLevelDirection } from "./sidenav-level-transition";

export const TreeViewport = ({
  scrollRef,
  levelTransition,
  deferRows,
  onScroll,
  children,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  deferRows?: { key: string; query: string | undefined };
  levelTransition: {
    container: RefObject<HTMLDivElement | null>;
    direction?: SidenavLevelDirection;
    onAnimationEnd(event: AnimationEvent<HTMLElement>): void;
  };
  onScroll(scrollTop: number): void;
  children: ReactNode;
}) => {
  // Commit the main view and its keyboard focus first. Returning to the project must show its rows immediately.
  const deferred = useDeferredValue(deferRows ? { children, ...deferRows } : null);
  const displayed = deferRows ? deferred : null;
  // The target may be cached, so a completed load alone cannot identify the visible rows.
  const current = !displayed || (displayed.key === deferRows?.key && displayed.query === deferRows.query);
  return (
    <ScrollArea
      flex="1"
      minH="0"
      w="full"
      viewportRef={scrollRef}
      viewportProps={{
        display: "block",
        maxH: "var(--workbench-menu-max-height, none)",
        style: { overflowX: "hidden" },
        onScroll: current ? (event) => onScroll(event.currentTarget.scrollTop) : undefined,
      }}
      contentProps={{
        style: { minWidth: "100%", width: "100%", minHeight: "100%", display: "flex", flexDirection: "column" },
      }}
    >
      <Box
        inert={!current}
        w="full"
        minW="0"
        flex="1 0 auto"
        display="flex"
        flexDirection="column"
        ref={levelTransition.container}
        data-nav-direction={levelTransition.direction}
        animation={
          levelTransition.direction
            ? `sidenav-level-${levelTransition.direction} {durations.panel-open} {easings.enter}`
            : undefined
        }
        _rtl={{ "--sidenav-level-sign": "-1" }}
        _motionReduce={{ animation: "none" }}
        onAnimationEnd={levelTransition.onAnimationEnd}
      >
        {displayed ? displayed.children : children}
      </Box>
    </ScrollArea>
  );
};
