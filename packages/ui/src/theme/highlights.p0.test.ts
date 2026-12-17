import { expect, test } from "bun:test";
import system from "./theme";

test("the merged theme inherits selection colors and confines Markdown highlights to editors", () => {
  const css = JSON.stringify(system.getGlobalCss());
  // A preset applying its own selection to every child would override the theme's inherited colors.
  expect(css.includes("*::selection")).toBe(false);
  expect(css).toContain(":root::selection");
  expect(css).toContain("[data-theme]::selection");
  for (const name of ["markdown-find", "markdown-find-active", "markdown-annotation"]) {
    expect(css).toContain(`[data-markdown-editor] ::highlight(${name})`);
  }
});
