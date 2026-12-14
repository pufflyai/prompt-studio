import { expect, test } from "bun:test";
import { settingsContentLayout } from "./settings-surface-panel";

test("a native table needs a bounded viewport for its toolbar and rows", () => {
  expect(
    settingsContentLayout({
      kind: "dataTable",
      columns: [{ id: "name", label: "Name" }],
      executeQuery: () => ({ rows: [] }),
    }),
  ).toBe("fill");
});

test("custom settings keep their chosen layout and ordinary pages use the settings scroller", () => {
  expect(settingsContentLayout({ kind: "webview", layout: "full-width", render: () => null })).toBe("full-width");
  expect(settingsContentLayout({ kind: "react", render: () => null })).toBeUndefined();
  expect(settingsContentLayout(undefined)).toBeUndefined();
});
