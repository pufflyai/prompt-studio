/// <reference types="vite/client" />
import "./workbench-shell.css";
import { UiScopeRoot, useThemePreference } from "@pstdio/ui";
import { resolveThemeFromTokens } from "@pstdio/ui-core/theme";
import { type CSSProperties, type ReactNode, useMemo } from "react";

import { WorkbenchColorTokens } from "./workbench-color-tokens";

export const WorkbenchThemeScope = ({ children }: { children: ReactNode }) => {
  const { themePreference, themePreferences } = useThemePreference();
  const selected = themePreferences.find((option) => option.id === themePreference);
  const theme = useMemo(
    () => resolveThemeFromTokens(selected?.mode ?? "light", selected?.tokens),
    [selected?.mode, selected?.tokens],
  );
  return (
    <UiScopeRoot
      className="workbench-theme-scope"
      data-pstdio-theme=""
      data-pstdio-input-style={theme.variables["--pstdio-input-border-style"]}
      data-pstdio-tab-style={theme.variables["--pstdio-tab-style"]}
      style={{ ...theme.variables, colorScheme: theme.mode } as CSSProperties}
    >
      <WorkbenchColorTokens value={theme.tokens}>{children}</WorkbenchColorTokens>
    </UiScopeRoot>
  );
};
