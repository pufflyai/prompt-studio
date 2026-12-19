import { Box } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import type { AnimationEvent, ReactNode, RefObject } from "react";
import type { SidenavLevelDirection } from "./sidenav-level-transition";

export const TreeViewport = ({
  scrollRef,
  levelTransition,
  onScroll,
  children,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  levelTransition: {
    container: RefObject<HTMLDivElement | null>;
    direction?: SidenavLevelDirection;
    onAnimationEnd(event: AnimationEvent<HTMLElement>): void;
  };
  onScroll(scrollTop: number): void;
  children: ReactNode;
}) => (
  <ScrollArea
    flex="1"
    minH="0"
    w="full"
    viewportRef={scrollRef}
    viewportProps={{
      display: "block",
      maxH: "var(--workbench-menu-max-height, none)",
      style: { overflowX: "hidden" },
      onScroll: (event) => onScroll(event.currentTarget.scrollTop),
    }}
    contentProps={{
      style: { minWidth: "100%", width: "100%", minHeight: "100%", display: "flex", flexDirection: "column" },
    }}
  >
    <Box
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
      {children}
    </Box>
  </ScrollArea>
);
