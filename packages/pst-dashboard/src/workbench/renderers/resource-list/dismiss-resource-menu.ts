import { createContext } from "react";

// Only a choice in this menu should dismiss it. Workspaces also restore sessions in the background.
export const DismissResourceMenu = createContext<(() => void) | undefined>(undefined);
