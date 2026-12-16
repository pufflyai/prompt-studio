import { describe, expect, test } from "bun:test";
import { renderedTitleBar } from "./observe-title-bar-appearance";
import { titleBarOverlayOptions } from "./title-bar-appearance";

describe("native title bar appearance", () => {
  test("uses the rendered title bar height and colors for native controls", () => {
    expect(titleBarOverlayOptions({ height: 43, color: "rgb(249, 251, 250)", symbolColor: "rgb(20, 24, 22)" })).toEqual(
      {
        height: 43,
        color: "rgb(249, 251, 250)",
        symbolColor: "rgb(20, 24, 22)",
      },
    );
  });

  test("rejects invalid appearance messages", () => {
    for (const value of [null, {}, { color: "red" }, { color: 12, symbolColor: "white" }]) {
      expect(() => titleBarOverlayOptions(value)).toThrow("Invalid title bar appearance");
    }
  });
});

test("project switches take the title bar height from the visible workbench", () => {
  const first = { clientHeight: 44 };
  const second = { clientHeight: 0 };
  const bars = [first, second];
  expect(renderedTitleBar(bars)).toBe(first);
  first.clientHeight = 0;
  expect(renderedTitleBar(bars)).toBeUndefined();
  second.clientHeight = 46;
  expect(renderedTitleBar(bars)).toBe(second);
});
