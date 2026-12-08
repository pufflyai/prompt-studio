import { expect, test } from "bun:test";
import { resolveGalleryTheme } from "./gallery-theme";

test("the selected retro theme keeps its palette and geometry when the app snapshot is stale", () => {
  const windows = resolveGalleryTheme({ id: "windows-98", mode: "light" });
  const arcade = resolveGalleryTheme({ id: "8-bit", mode: "dark" });

  expect(windows.variables).toMatchObject({
    "--ui-background": "#C0C0C0",
    "--pstdio-input-border-style": "inset",
    "--pstdio-tab-style": "beveled",
  });
  expect(arcade.variables).toMatchObject({
    "--ui-background": "#140C24",
    "--ui-font-sans": '"Courier New", ui-monospace, monospace',
  });
  expect(
    resolveGalleryTheme({ id: "pstdio.base-themes.theme.windows-98", mode: arcade.mode, tokens: arcade.tokens }),
  ).toEqual(windows);
  expect(
    resolveGalleryTheme({ id: "pstdio.base-themes.theme.8-bit", mode: windows.mode, tokens: windows.tokens }),
  ).toEqual(arcade);
});

test("other appearance contributions still use the host palette", () => {
  expect(
    resolveGalleryTheme({
      id: "project.theme.custom",
      mode: "dark",
      tokens: { "colors.bg": "#182030", "uiCore.radius": "0" },
    }),
  ).toMatchObject({ mode: "dark", variables: { "--ui-background": "#182030", "--ui-radius": "0px" } });
});
