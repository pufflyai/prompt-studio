import { describe, expect, test } from "bun:test";
import { contrast } from "./color";
import { createThemeTokens } from "./roles";
import { uiCoreGeometryFromTokens } from "./ui-core-geometry";
import { createMonacoTheme, inferThemeMode, parseVsCodeColorTheme } from "./vscode";

describe("theme asset conversion", () => {
  test("keeps derived surfaces readable at the canvas contrast boundary", () => {
    for (const [background, foreground] of [
      ["#767676", "#FFFFFF"],
      ["#757575", "#000000"],
    ]) {
      const tokens = createThemeTokens("dark", {
        colors: { "editor.background": background, "editor.foreground": foreground },
      });
      for (const role of ["bg.subtle", "bg.hover", "bg.active", "bg.muted", "bg.elevated", "bg.emphasized"]) {
        expect(contrast(tokens[`colors.${role}`], tokens["colors.fg"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens[`colors.${role}`], tokens["colors.bg"])).toBeGreaterThanOrEqual(1.08);
      }
    }
  });
  test("keeps neutral surfaces readable when component palettes invert their text", () => {
    const tokens = createThemeTokens("dark", {
      colors: {
        "editor.background": "#000000",
        "editor.foreground": "#FFFFFF",
        "editorWidget.background": "#FFFFFF",
        "sideBar.background": "#FFFFFF",
        "list.hoverBackground": "#FFFFFF",
        "list.hoverForeground": "#000000",
      },
    });
    for (const role of ["bg.panel", "bg.subtle", "bg.hover"]) {
      expect(contrast(tokens[`colors.${role}`], tokens["colors.fg"])).toBeGreaterThanOrEqual(4.5);
    }
  });
  test("derives missing menu feedback from the menu surface", () => {
    const tokens = createThemeTokens("dark", {
      colors: {
        "editor.background": "#000000",
        "editor.foreground": "#FFFFFF",
        "menu.background": "#292929",
      },
    });
    expect(contrast(tokens["colors.bg.menu-item.default"], tokens["colors.bg.menu-item.hover"])).toBeGreaterThanOrEqual(
      1.08,
    );
  });
  test("infers brightness from all channels and honors declared modes", () => {
    expect(inferThemeMode({ colors: { "editor.background": "#00FF00" } })).toBe("light");
    expect(inferThemeMode({ colors: { "editor.background": "#FF0000" } })).toBe("light");
    expect(inferThemeMode({ colors: { "editor.background": "#220022" } })).toBe("dark");
    expect(inferThemeMode({ type: "hcLight" })).toBe("light");
    expect(inferThemeMode({ type: "light" }, "dark")).toBe("dark");
  });

  test("expands short syntax colors and preserves empty font-style resets", () => {
    const result = createMonacoTheme("dark", {
      tokenColors: [{ scope: "comment, string", settings: { foreground: "#ABC", fontStyle: "" } }],
    });
    expect(result.rules).toEqual([
      { token: "comment", foreground: "AABBCC", fontStyle: "" },
      { token: "string", foreground: "AABBCC", fontStyle: "" },
    ]);
  });

  test("rejects unsupported or malformed assets with useful messages", () => {
    expect(() => parseVsCodeColorTheme({ tokenColors: "./syntax.tmTheme" })).toThrow("inline array");
    expect(() => parseVsCodeColorTheme({ include: "./base.json" })).toThrow("inline the included");
    expect(() => parseVsCodeColorTheme({ colors: { "editor.background": 12 } })).toThrow("hexadecimal");
    expect(() => parseVsCodeColorTheme({ tokenColors: [null] })).toThrow("syntax rule");
    expect(() => parseVsCodeColorTheme({ tokenColors: [{ settings: { foreground: "invalid" } }] })).toThrow(
      "hexadecimal",
    );
  });

  test("resolves transparent app surfaces against the declared base mode", () => {
    const tokens = createThemeTokens("dark", {
      colors: { "editor.background": "#00000000", "editor.foreground": "#FFFFFF" },
    });
    expect(tokens["colors.bg"]).toBe("#07090E");
    expect(contrast(tokens["colors.bg"], tokens["colors.fg"])).toBeGreaterThanOrEqual(4.5);
  });

  test("keeps explicit app roles authoritative and out of editor colors", () => {
    const theme = {
      colors: { "editor.background": "#222222" },
      pstdio: { colors: { "bg.subtle": "#222222", "border.accent": "#ABCDEF" } },
    };
    expect(createThemeTokens("dark", theme)["colors.bg.subtle"]).toBe("#222222");
    expect(createMonacoTheme("dark", theme).colors).toEqual(theme.colors);
  });

  test("keeps pressed text readable when the pressed surface is transparent", () => {
    const tokens = createThemeTokens("dark", {
      colors: {
        "editor.background": "#000000",
        "button.background": "#FFFFFF",
        "button.foreground": "#000000",
      },
      pstdio: { colors: { "bg.button.primary.pressed": "#FFFFFF00" } },
    });
    expect(contrast(tokens["colors.fg.button.primary.pressed"], "#000000")).toBeGreaterThanOrEqual(4.5);
  });

  test("maps the VS Code link color to the link role only when the theme sets one", () => {
    expect(createThemeTokens("light", { colors: { "textLink.foreground": "#8A3FFC" } })["colors.fg.link"]).toBe(
      "#8A3FFC",
    );
    expect(createThemeTokens("light", {})["colors.fg.link"]).toBeUndefined();
    expect(
      createThemeTokens("light", {
        colors: { "textLink.foreground": "#8A3FFC" },
        pstdio: { colors: { "fg.link": "#005C5C" } },
      })["colors.fg.link"],
    ).toBe("#005C5C");
  });

  test("keeps valid display and document typefaces and drops invalid ones", () => {
    const tokens = createThemeTokens("light", {
      pstdio: {
        uiCore: {
          displayFontFamily: ["Playfair Display", "serif"],
          documentFontFamily: ["Georgia", "serif"],
        },
      },
    });
    expect(tokens["uiCore.displayFontFamily"]).toBe("Playfair Display,serif");
    expect(tokens["uiCore.documentFontFamily"]).toBe("Georgia,serif");
    expect(uiCoreGeometryFromTokens(tokens)).toEqual({
      displayFontFamily: ["Playfair Display", "serif"],
      documentFontFamily: ["Georgia", "serif"],
    });

    const invalid = createThemeTokens("light", {
      pstdio: { uiCore: { displayFontFamily: [], documentFontFamily: ["Georgia; color: red", "serif"] } },
    });
    expect(invalid["uiCore.displayFontFamily"]).toBeUndefined();
    expect(invalid["uiCore.documentFontFamily"]).toBeUndefined();
    expect(uiCoreGeometryFromTokens({ "uiCore.documentFontFamily": "Georgia,url(x)" })).toEqual({});
  });

  test("document typography round trips only valid numeric overrides", () => {
    const uiCore = {
      documentFontSize: 16,
      documentLineHeight: 1.75,
      documentHeadingWeight: 600,
      documentH1Size: 28,
      documentH2Size: 22,
      documentH3Size: 18,
    };
    expect(uiCoreGeometryFromTokens(createThemeTokens("light", { pstdio: { uiCore } }))).toEqual(uiCore);
    expect(uiCoreGeometryFromTokens(createThemeTokens("light", {}))).toEqual({});
    const invalid = createThemeTokens("light", {
      pstdio: {
        uiCore: {
          documentFontSize: 0,
          documentLineHeight: -1,
          documentHeadingWeight: 1001,
          documentH1Size: Infinity,
          documentH2Size: NaN,
          documentH3Size: 0,
        },
      },
    });
    expect(Object.keys(invalid).filter((key) => key.startsWith("uiCore.document"))).toEqual([]);
    expect(
      uiCoreGeometryFromTokens({ "uiCore.documentHeadingWeight": "0.5", "uiCore.documentLineHeight": "0" }),
    ).toEqual({});
  });
});
