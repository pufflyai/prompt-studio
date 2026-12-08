import type { ThemeAppearance } from "./theme";

export const applyTheme = (target: HTMLElement, theme: ThemeAppearance) => {
  for (const [name, value] of Object.entries(theme.variables)) target.style.setProperty(name, value);
  target.style.colorScheme = theme.mode;
  target.setAttribute("data-pstdio-theme", "");
  target.setAttribute("data-pstdio-tab-style", theme.variables["--pstdio-tab-style"]);
  target.setAttribute("data-pstdio-input-style", theme.variables["--pstdio-input-border-style"]);
  target.setAttribute("data-pstdio-alert-style", theme.variables["--pstdio-alert-style"] ?? "plain");
  target.setAttribute("data-pstdio-scrollbar-style", theme.variables["--pstdio-scrollbar-style"] ?? "overlay");
};
