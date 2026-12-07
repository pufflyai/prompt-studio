import { createContext } from "react";

// Extension resource icons can name any semantic color supplied by the active theme.
export const WorkbenchColorTokens = createContext<Readonly<Record<string, string>>>({});
