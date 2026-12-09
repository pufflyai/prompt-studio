import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolveGalleryTheme } from "./gallery-theme";

test("a retro theme keeps its palette, mode and geometry however its id arrives", () => {
  const windows = resolveGalleryTheme({ id: "windows-98", mode: "dark" });
  const arcade = resolveGalleryTheme({ id: "8-bit", mode: "light" });

  expect(windows.mode).toBe("light");
  expect(windows.tokens).toMatchObject({ "colors.bg": "#C0C0C0", "uiCore.inputBorderStyle": "inset" });
  expect(arcade.mode).toBe("dark");
  expect(arcade.tokens).toMatchObject({ "colors.bg": "#140C24" });
  expect(resolveGalleryTheme({ id: "pstdio.dev.theme.windows-98", mode: "dark", tokens: {} })).toEqual(windows);
});

test("other themes use the host's tokens, or this project's when the host sends only an id", () => {
  const custom = { id: "project.theme.custom", mode: "dark" as const, tokens: { "colors.bg": "#182030" } };
  expect(resolveGalleryTheme(custom)).toEqual(custom);
  expect(resolveGalleryTheme({ id: "charts-forest", mode: "light" }).tokens).toBeDefined();
});

test("the gallery's retro theme copies match the Prompt Studio Dev themes", () => {
  for (const name of ["windows-98-color-theme.json", "8-bit-color-theme.json"]) {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(read(`./retro-themes/${name}`)).toBe(read(`../../../../.pstdio/extensions/pstdio-dev/themes/${name}`));
  }
});
