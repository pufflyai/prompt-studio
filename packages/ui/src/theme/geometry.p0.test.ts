import { describe, expect, test } from "bun:test";
import { createThemeTokens, type UiCoreGeometry } from "pstdio-theme";
import { themeGeometryGlobalCss, themeGeometryTokens } from "./geometry";
import system from "./theme";

// The shape block of the bundled Windows 98 theme (`extensions/pstdio-base-themes`).
const windows98: UiCoreGeometry = {
  spacing: 3.5,
  radius: 0,
  borderWidth: 2,
  focusWidth: 1,
  fontFamily: ["Tahoma", "MS Sans Serif", "Arial", "sans-serif"],
  monoFontFamily: ["Courier New", "monospace"],
  buttonBorderStyle: "outset",
  inputBorderStyle: "inset",
  alertStyle: "framed",
  scrollbarStyle: "beveled",
  scrollbarSize: 16,
  tabStyle: "beveled",
  tabRadius: 2,
  tabSelectedRise: 2,
};

const tokensFor = (uiCore?: UiCoreGeometry) => createThemeTokens("light", { pstdio: { uiCore } });

describe("themeGeometryTokens", () => {
  test("a theme without a shape block changes nothing", () => {
    expect(themeGeometryTokens(tokensFor())).toEqual({});
  });

  test("square corners, theme fonts and bevel widths become Chakra tokens", () => {
    const out = themeGeometryTokens(tokensFor(windows98));

    for (const name of ["2xs", "xs", "sm", "md", "lg", "xl"]) expect(out[`radii.${name}`]).toBe("0px");
    expect(out["fonts.body"]).toBe('"Tahoma", "MS Sans Serif", "Arial", sans-serif');
    expect(out["fonts.heading"]).toBe(out["fonts.body"]);
    expect(out["fonts.mono"]).toBe('"Courier New", monospace');
    expect(out["pstdio.border-width"]).toBe("2px");
    expect(out["pstdio.thick-borders"]).toBe("on");
    expect(out["pstdio.tab-radius"]).toBe("2px");
  });

  test("spacing scales the layout sizes and leaves purpose-built ones alone", () => {
    const out = themeGeometryTokens(tokensFor({ spacing: 6 }));

    expect(out["spacing.md"]).toBe("calc(1rem * 1.5)");
    expect(out["spacing.none"]).toBeUndefined();
    expect(out["spacing.window-controls-mac"]).toBeUndefined();
    expect(themeGeometryTokens(tokensFor({ spacing: 4 }))["spacing.md"]).toBeUndefined();
  });
});

describe("themeGeometryGlobalCss", () => {
  test("every bevel style a bundled theme can ask for has rules", () => {
    const tokens = tokensFor(windows98);
    const flags = Object.entries(tokens).filter(([name]) => /^uiCore\.\w+Style$/.test(name));

    expect(flags.length).toBe(5);
    for (const [name, value] of flags) {
      expect(themeGeometryGlobalCss).toHaveProperty([`@container style(--chakra-${name.replace(".", "-")}: ${value})`]);
    }
  });

  test("the rules ship in the Chakra system every view renders", () => {
    const global = JSON.stringify(system.getGlobalCss());

    expect(global).toContain("@container style(--chakra-uiCore-buttonBorderStyle: outset)");
    expect(global).toContain("@container style(--chakra-pstdio-thick-borders: on)");
  });
});
