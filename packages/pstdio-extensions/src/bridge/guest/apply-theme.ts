/**
 * Applies the host's theme to a webview document: colour mode, `--chakra-*` variables and the host's
 * theme style rules. Variables the new theme leaves out are removed: a stale style flag (say
 * `buttonBorderStyle: outset`) would otherwise keep the previous theme's bevels in this view.
 */
export const createThemeApplier = (doc: Document) => {
  const applied = new Set<string>();

  const applyStyles = (styles: string | undefined) => {
    // An older host sends no styles; keep whatever this view already has.
    if (styles === undefined) return;
    let element = doc.getElementById("pstdio-theme-styles");
    if (!element) {
      element = doc.createElement("style");
      element.id = "pstdio-theme-styles";
      doc.head.appendChild(element);
    }
    if (element.textContent !== styles) element.textContent = styles;
  };

  return (theme: string, variables: Record<string, string>, styles?: string) => {
    applyStyles(styles);
    const root = doc.documentElement;
    root.classList.remove(theme === "dark" ? "light" : "dark");
    root.classList.add(theme);
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;

    for (const name of applied) if (!(name in variables)) root.style.removeProperty(name);
    applied.clear();
    for (const [name, value] of Object.entries(variables)) {
      if (!name.startsWith("--")) continue;
      root.style.setProperty(name, value);
      applied.add(name);
    }
  };
};
