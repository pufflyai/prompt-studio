import type { Menu } from "@chakra-ui/react";
import type { RefObject } from "react";
import { createContext, useContext } from "react";

/** Nested popup portals belong inside the closest modal content. */
export type PortalContainerRef = RefObject<HTMLElement | null> | undefined;
export const PortalContainerContext = createContext<PortalContainerRef>(undefined);

/** Fixed popup positioning escapes a modal's clipped, scrolling content. */
export const usePortalPositioning = (positioning: Menu.RootProps["positioning"]): Menu.RootProps["positioning"] =>
  useContext(PortalContainerContext)
    ? { strategy: "fixed" as const, hideWhenDetached: true, ...positioning }
    : positioning;
