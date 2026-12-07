import * as sharedUi from "@pstdio/ui";
import type { ComponentType, ReactNode } from "react";

// The declared extension pin still provides the V1 theme. Staged UI consumers inherit the host's UI SDK theme.
const legacy = sharedUi as {
  ChakraProvider?: ComponentType<{ value: unknown; children: ReactNode }>;
  psTheme?: unknown;
};

export const WorkspaceGuestTheme = ({ children }: { children: ReactNode }) => {
  const Provider = legacy.ChakraProvider;
  return Provider && legacy.psTheme ? <Provider value={legacy.psTheme}>{children}</Provider> : children;
};
