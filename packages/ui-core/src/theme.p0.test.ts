import { describe, expect, test } from "bun:test";
import { resolveTheme, resolveThemeFromTokens } from "./theme";

describe("UI foundation theme", () => {
  test("projects the Prompt Studio palette into the SDK color variables", () => {
    const theme = resolveTheme({
      type: "dark",
      colors: {
        "editor.background": "#182030",
        "editor.foreground": "#EFF4FF",
        "button.background": "#ABCDEF",
        "button.foreground": "#000000",
        errorForeground: "#DE778E",
        focusBorder: "#F0CE80",
        "input.border": "#7288A0",
        "terminal.ansiGreen": "#79D594",
      },
    });

    expect(theme.mode).toBe("dark");
    expect(theme.variables).toMatchObject({
      "--pstdio-editor-background": "#182030",
      "--pstdio-editor-foreground": "#EFF4FF",
      "--ui-background": "#182030",
      "--ui-foreground": "#EFF4FF",
      "--ui-muted": theme.tokens["colors.bg.muted"],
      "--ui-muted-foreground": theme.tokens["colors.fg.muted"],
      "--ui-border": "#7288A0",
      "--ui-input": "#7288A0",
      "--ui-primary": "#ABCDEF",
      "--ui-primary-foreground": "#000000",
      "--ui-destructive": "#DE778E",
      "--ui-ring": "#F0CE80",
      "--ui-ring-border": "#F0CE80",
      "--pstdio-border-subtle": theme.tokens["colors.border.subtle"],
      "--pstdio-surface-hover": theme.tokens["colors.bg.hover"],
      "--pstdio-menu-background": theme.tokens["colors.bg.menu-item.default"],
      "--pstdio-menu-foreground": theme.tokens["colors.fg.menu-item.default"],
      "--pstdio-menu-highlight": theme.tokens["colors.bg.menu-item.focus"],
      "--pstdio-menu-highlight-foreground": theme.tokens["colors.fg.menu-item.focus"],
      "--pstdio-font-interface": "Onest, sans-serif",
      "--ui-font-sans": "Inter, sans-serif",
      "--ui-spacing": "0.25rem",
      "--ui-radius": "4px",
      "--pstdio-button-radius": "4px",
      "--pstdio-border-width": "1px",
      "--pstdio-focus-width": "1px",
      "--pstdio-control-padding": "calc(var(--ui-spacing) * 3)",
      "--pstdio-panel-padding": "calc(var(--ui-spacing) * 3)",
      "--pstdio-button-border-style": "solid",
      "--pstdio-quiet-action-border": "initial",
      "--pstdio-quiet-action-background": "transparent",
      "--pstdio-quiet-action-foreground": "var(--ui-muted-foreground)",
    });
    expect(theme.tokens["colors.vscode.terminal.ansiGreen"]).toBe("#79D594");
  });

  test("resolves a complete palette for every mode and discards prior custom colors", () => {
    const custom = resolveTheme({ pstdio: { colors: { "bg.muted": "#111111" } } }, "dark");
    const light = resolveTheme({}, "light");
    const dark = resolveTheme({}, "dark");

    expect(custom.variables["--ui-muted"]).toBe("#111111");
    expect(light.mode).toBe("light");
    expect(dark.mode).toBe("dark");
    expect(light.variables["--ui-background"]).not.toBe(dark.variables["--ui-background"]);
    expect(Object.keys(light.variables)).toEqual(Object.keys(dark.variables));
    expect(dark.variables["--ui-muted"]).not.toBe(custom.variables["--ui-muted"]);
  });

  test("uses the host's colors and fills missing roles from its mode", () => {
    const theme = resolveThemeFromTokens("dark", {
      "colors.bg": "#182030",
      "colors.border.accent": "#F0CE80",
      "colors.vscode.terminal.ansiGreen": "#79D594",
      "colors.border": "var(--some-unresolved-color)",
    });

    expect(theme.mode).toBe("dark");
    expect(theme.variables["--ui-background"]).toBe("#182030");
    expect(theme.variables["--ui-ring"]).toBe("#F0CE80");
    expect(theme.variables["--ui-border"]).toMatch(/^#[\da-f]+$/i);
    expect(theme.tokens["colors.vscode.terminal.ansiGreen"]).toBe("#79D594");
    expect(resolveThemeFromTokens("light")).toEqual(resolveTheme({}, "light"));
  });

  test("applies geometry carried by global theme tokens", () => {
    const theme = resolveThemeFromTokens("light", {
      "colors.bg": "#FFFFFF",
      "uiCore.spacing": "7",
      "uiCore.fontSize": "16",
      "uiCore.iconSize": "18",
      "uiCore.controlHeight": "30",
      "uiCore.scrollbarSize": "12",
    });
    expect(theme.variables).toMatchObject({
      "--ui-spacing": "7px",
      "--ui-font-size": "16px",
      "--pstdio-icon-size": "18px",
      "--pstdio-control-height": "30px",
      "--pstdio-scrollbar-size": "12px",
    });
    expect(resolveThemeFromTokens(theme.mode, theme.tokens).variables).toEqual(theme.variables);
    expect(resolveThemeFromTokens("light", { "uiCore.spacing": "-7" }).variables["--ui-spacing"]).toBe("0.25rem");
  });

  test("carries beveled tabs and independently square shapes through theme tokens", () => {
    const source = resolveTheme(
      {
        pstdio: {
          colors: { "bg.tab.selected": "#C0C0C0", "border.tab.light": "#FFFFFF" },
          uiCore: {
            tabStyle: "beveled",
            tabBorderWidth: 3,
            tabRadius: 2,
            tabGap: 1,
            tabPadding: 8,
            tabSelectedRise: 4,
            avatarRadius: 0,
            fullRadius: 0,
            pillRadius: 0,
          },
        },
      },
      "light",
    );
    expect(resolveThemeFromTokens("light", source.tokens).variables).toMatchObject({
      "--pstdio-tab-style": "beveled",
      "--pstdio-tab-border-width": "3px",
      "--pstdio-tab-radius": "2px",
      "--pstdio-tab-gap": "1px",
      "--pstdio-tab-padding": "8px",
      "--pstdio-tab-selected-rise": "4px",
      "--pstdio-tab-selected": "#C0C0C0",
      "--pstdio-tab-edge-light": "#FFFFFF",
      "--pstdio-avatar-radius": "0px",
      "--pstdio-radius-pill": "0px",
      "--pstdio-radius-full": "0px",
    });
    expect(resolveThemeFromTokens("light").variables["--pstdio-tab-style"]).toBe("flat");
  });

  test("carries theme font stacks and recessed inputs through host tokens", () => {
    const source = resolveTheme({
      pstdio: {
        colors: { "border.input.light": "#FFFFFF", "border.input.dark": "#4E4C48" },
        uiCore: {
          fontFamily: ["MS Sans Serif", "Tahoma", "sans-serif"],
          monoFontFamily: ["Courier New", "monospace"],
          inputBorderStyle: "inset",
          borderWidth: 2,
        },
      },
    });

    expect(resolveThemeFromTokens("light", source.tokens).variables).toMatchObject({
      "--ui-font-sans": '"MS Sans Serif", "Tahoma", sans-serif',
      "--pstdio-font-interface": '"MS Sans Serif", "Tahoma", sans-serif',
      "--ui-font-mono": '"Courier New", monospace',
      "--pstdio-input-border-style": "inset",
      "--pstdio-input-edge-light": "#FFFFFF",
      "--pstdio-input-edge-dark": "#4E4C48",
    });
    const next = resolveThemeFromTokens("light", {
      "uiCore.fontFamily": "invalid; color: red",
      "uiCore.monoFontFamily": "url(example)",
      "uiCore.inputBorderStyle": "dashed",
    });
    expect(next.variables["--ui-font-sans"]).toBe(resolveTheme().variables["--ui-font-sans"]);
    expect(next.variables["--ui-font-mono"]).toBe(resolveTheme().variables["--ui-font-mono"]);
    expect(next.variables["--pstdio-input-border-style"]).toBe("solid");
  });

  test("carries custom alert and scrollbar styles through host tokens with opt-in defaults", () => {
    const source = resolveTheme({
      pstdio: {
        colors: {
          "bg.alert.title": "#142F91",
          "bg.scrollbar.thumb": "#B8B8B8",
          "border.bevel.dark": "#4E4C48",
        },
        uiCore: { alertStyle: "framed", scrollbarStyle: "beveled", scrollbarSize: 16 },
      },
    });

    expect(resolveThemeFromTokens(source.mode, source.tokens).variables).toMatchObject({
      "--pstdio-alert-style": "framed",
      "--pstdio-alert-title-background": "#142F91",
      "--pstdio-scrollbar-style": "beveled",
      "--pstdio-scrollbar-beveled-control": "#B8B8B8",
      "--pstdio-scrollbar-size": "16px",
      "--pstdio-bevel-dark": "#4E4C48",
    });
    expect(
      resolveThemeFromTokens("light", { "uiCore.alertStyle": "unknown", "uiCore.scrollbarStyle": "unknown" }).variables,
    ).toMatchObject({
      "--pstdio-alert-style": "plain",
      "--pstdio-scrollbar-style": "overlay",
    });
  });
});

describe("UI foundation control geometry", () => {
  test("projects the type scale and custom radii independently of the surface radius", () => {
    const defaults = resolveTheme({}, "dark");
    const custom = resolveThemeFromTokens("dark", {
      "uiCore.fontSize": "14",
      "uiCore.titleSize": "26",
      "uiCore.headingSize": "20",
      "uiCore.subtitleSize": "16",
      "uiCore.labelSize": "13",
      "uiCore.captionSize": "11",
      "uiCore.buttonRadius": "6",
      "uiCore.tabRadius": "3",
    });

    expect(custom.variables).toMatchObject({
      "--ui-font-size": "14px",
      "--pstdio-font-title": "26px",
      "--pstdio-font-heading": "20px",
      "--pstdio-font-subtitle": "16px",
      "--pstdio-font-label": "13px",
      "--pstdio-font-caption": "11px",
      "--ui-radius": "4px",
      "--pstdio-button-radius": "6px",
      "--pstdio-tab-radius": "3px",
    });
    expect(resolveThemeFromTokens("dark", custom.tokens)).toEqual(custom);
    expect(defaults.variables).toMatchObject({
      "--ui-radius": "4px",
      "--pstdio-button-radius": "4px",
      "--pstdio-tab-radius": "4px",
    });
    expect(resolveThemeFromTokens("dark", { "uiCore.radius": "0" }).variables).toMatchObject({
      "--ui-radius": "0px",
      "--pstdio-button-radius": "0px",
      "--pstdio-tab-radius": "0px",
    });
  });

  test("projects supported geometry without changing the source palette", () => {
    const geometry = {
      spacing: 6,
      radius: 0,
      borderWidth: 3,
      controlPadding: 16,
      panelPadding: 18,
      buttonBorderStyle: "outset",
    };
    const defaultTheme = resolveThemeFromTokens("dark", { "colors.bg": "#182030" });
    const custom = resolveThemeFromTokens("dark", { "colors.bg": "#182030" }, geometry);
    expect(Object.fromEntries(Object.entries(custom.tokens).filter(([name]) => name.startsWith("colors.")))).toEqual(
      defaultTheme.tokens,
    );
    expect(custom.variables).toMatchObject({
      "--ui-spacing": "6px",
      "--ui-radius": "0px",
      "--pstdio-border-width": "3px",
      "--pstdio-control-padding": "16px",
      "--pstdio-panel-padding": "18px",
      "--pstdio-button-border-style": "outset",
      "--pstdio-quiet-action-border": "var(--ui-input)",
      "--pstdio-quiet-action-background": "var(--ui-background)",
      "--pstdio-quiet-action-foreground": "var(--ui-foreground)",
    });
    expect(
      resolveTheme({ pstdio: { uiCore: { spacing: -1, radius: Infinity, buttonBorderStyle: "invalid" } } }, "dark"),
    ).toEqual(resolveTheme({}, "dark"));
  });
});
