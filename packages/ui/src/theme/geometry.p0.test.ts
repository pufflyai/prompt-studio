import { describe, expect, test } from "bun:test";
import { createThemeTokens, type UiCoreGeometry } from "pstdio-theme";
import { themeGeometryTokens } from "./geometry";

const squareTheme: UiCoreGeometry = {
  radius: 0,
  borderWidth: 2,
  fontFamily: ["Tahoma", "MS Sans Serif", "Arial", "sans-serif"],
  monoFontFamily: ["Courier New", "monospace"],
  tabRadius: 2,
};

const tokensFor = (uiCore?: UiCoreGeometry) => createThemeTokens("light", { pstdio: { uiCore } });

describe("themeGeometryTokens", () => {
  test("a theme without a shape block changes nothing", () => {
    expect(themeGeometryTokens(tokensFor())).toEqual({});
  });

  test("square corners, theme fonts and bevel widths become Chakra tokens", () => {
    const out = themeGeometryTokens(tokensFor(squareTheme));

    for (const name of ["2xs", "xs", "sm", "md", "lg", "xl"]) expect(out[`radii.${name}`]).toBe("0px");
    expect(out["fonts.body"]).toBe('"Tahoma", "MS Sans Serif", "Arial", sans-serif');
    expect(out["fonts.heading"]).toBe(out["fonts.body"]);
    expect(out["fonts.mono"]).toBe('"Courier New", monospace');
    expect(out["pstdio.border-width"]).toBe("2px");
    expect(out["pstdio.thick-borders"]).toBe("on");
    expect(out["pstdio.tab-radius"]).toBe("2px");
  });

  test("a theme font sets the display and document typefaces unless the theme sets its own", () => {
    const serif = '"Georgia", serif';
    const out = themeGeometryTokens(tokensFor(squareTheme));
    expect(out["fonts.display"]).toBe(out["fonts.body"]);
    expect(out["fonts.document"]).toBe(out["fonts.body"]);

    const own = themeGeometryTokens(
      tokensFor({ ...squareTheme, displayFontFamily: ["Georgia", "serif"], documentFontFamily: ["Georgia", "serif"] }),
    );
    expect(own["fonts.display"]).toBe(serif);
    expect(own["fonts.document"]).toBe(serif);
    expect(own["fonts.body"]).toBe(out["fonts.body"]);

    const documentOnly = themeGeometryTokens(tokensFor({ documentFontFamily: ["Georgia", "serif"] }));
    expect(documentOnly).toEqual({ "fonts.document": serif });
  });

  test("document sizes use pixels while line height and heading weight stay unitless", () => {
    expect(
      themeGeometryTokens(
        tokensFor({
          documentFontSize: 16,
          documentLineHeight: 1.75,
          documentHeadingWeight: 600,
          documentH1Size: 28,
          documentH2Size: 22,
          documentH3Size: 18,
        }),
      ),
    ).toEqual({
      "pstdio.document-font-size": "16px",
      "pstdio.document-line-height": "1.75",
      "pstdio.document-heading-weight": "600",
      "pstdio.document-h1-size": "28px",
      "pstdio.document-h2-size": "22px",
      "pstdio.document-h3-size": "18px",
    });
    expect(themeGeometryTokens(tokensFor({}))).toEqual({});
    expect(
      themeGeometryTokens({
        "uiCore.documentFontSize": "0",
        "uiCore.documentH2Size": "-22",
        "uiCore.documentLineHeight": "1.75em",
        "uiCore.documentHeadingWeight": "1001",
      }),
    ).toEqual({});
  });

  test("invalid display and document typefaces are ignored", () => {
    const out = themeGeometryTokens(
      tokensFor({ displayFontFamily: ["Georgia; color: red"], documentFontFamily: [] } as UiCoreGeometry),
    );
    expect(out).toEqual({});
  });

  test("spacing scales the layout sizes and leaves purpose-built ones alone", () => {
    const out = themeGeometryTokens(tokensFor({ spacing: 6 }));

    expect(out["spacing.md"]).toBe("calc(1rem * 1.5)");
    expect(out["spacing.3.5xl"]).toBeDefined();
    expect(out["spacing.none"]).toBeUndefined();
    expect(out["spacing.window-controls-mac"]).toBeUndefined();
    expect(themeGeometryTokens(tokensFor({ spacing: 4 }))["spacing.md"]).toBeUndefined();
  });
});
