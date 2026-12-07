import type { RefObject } from "react";
import { createContext } from "react";

/** Nested popup portals belong inside the closest modal content. */
export type PortalContainerRef = RefObject<HTMLElement | null> | undefined;
export const PortalContainerContext = createContext<PortalContainerRef>(undefined);
