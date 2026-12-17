import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createThemeTokens, type UiCoreGeometry } from "pstdio-theme";
import { themeGeometryGlobalCss, themeGeometryTokens } from "./geometry";
import system from "./theme";

// The shape block of the Windows 98 theme shipped by Prompt Studio Dev.
const windows98 = (
  JSON.parse(
    readFileSync(
      new URL("../../../../.pstdio/extensions/pstdio-dev/themes/windows-98-color-theme.json", import.meta.url),
      "utf8",
    ),
  ) as { pstdio: { uiCore: UiCoreGeometry } }
).pstdio.uiCore;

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

  test("a theme font sets the display and document typefaces unless the theme sets its own", () => {
    const serif = '"Georgia", serif';
    const out = themeGeometryTokens(tokensFor(windows98));
    expect(out["fonts.display"]).toBe(out["fonts.body"]);
    expect(out["fonts.document"]).toBe(out["fonts.body"]);

    const own = themeGeometryTokens(
      tokensFor({ ...windows98, displayFontFamily: ["Georgia", "serif"], documentFontFamily: ["Georgia", "serif"] }),
    );
    expect(own["fonts.display"]).toBe(serif);
    expect(own["fonts.document"]).toBe(serif);
    expect(own["fonts.body"]).toBe(out["fonts.body"]);

    const documentOnly = themeGeometryTokens(tokensFor({ documentFontFamily: ["Georgia", "serif"] }));
    expect(documentOnly).toEqual({ "fonts.document": serif });
  });

  test("invalid display and document typefaces are ignored", () => {
    const out = themeGeometryTokens(
      tokensFor({ displayFontFamily: ["Georgia; color: red"], documentFontFamily: [] } as UiCoreGeometry),
    );
    expect(out).toEqual({});
  });

  test("the document typeface and link color default to the body font and the current blue", () => {
    const css = JSON.stringify(system.getTokenCss());
    expect(css).toContain('"--chakra-fonts-document":"var(--chakra-fonts-body)"');
    expect(css).toContain('"--chakra-colors-fg-link":"var(--chakra-colors-blue-600)"');
  });

  test("document text sizes, line height and heading weight become Chakra variables", () => {
    const out = themeGeometryTokens(
      tokensFor({
        documentFontSize: 16,
        documentLineHeight: 1.75,
        documentHeading1Size: 30,
        documentHeading2Size: 22,
        documentHeading3Size: 18,
        documentHeadingWeight: 600,
      }),
    );
    expect(out).toEqual({
      "font-sizes.document": "16px",
      "font-sizes.document-h1": "30px",
      "font-sizes.document-h2": "22px",
      "font-sizes.document-h3": "18px",
      "line-heights.document": "1.75",
      "font-weights.document-heading": "600",
    });
    expect(
      themeGeometryTokens(tokensFor({ documentLineHeight: 9, documentHeadingWeight: Number.NaN } as UiCoreGeometry)),
    ).toEqual({});
  });

  test("document text keeps today's sizes and weight by default", () => {
    const css = JSON.stringify(system.getTokenCss());
    expect(css).toContain('"--chakra-font-sizes-document":"var(--chakra-font-sizes-md)"');
    expect(css).toContain('"--chakra-font-sizes-document-h1":"var(--chakra-font-sizes-4xl)"');
    expect(css).toContain('"--chakra-font-sizes-document-h2":"var(--chakra-font-sizes-3xl)"');
    expect(css).toContain('"--chakra-font-sizes-document-h3":"var(--chakra-font-sizes-lg)"');
    expect(css).toContain('"--chakra-line-heights-document":"171%"');
    expect(css).toContain('"--chakra-font-weights-document-heading":"var(--chakra-font-weights-medium)"');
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

describe("themeGeometryGlobalCss", () => {
  test("every bevel style a bundled theme can ask for has rules", () => {
    const tokens = tokensFor(windows98);
    const flags = Object.entries(tokens).filter(([name]) => /^uiCore\.\w+Style$/.test(name));

    expect(flags.length).toBe(7);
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
