import { expect, test } from "bun:test";
import { type HomeKeyEvent, type HomeKeyNode, shouldJumpToStart } from "./chat-home-key";

const node = (overrides: Partial<HomeKeyNode> = {}): HomeKeyNode => ({
  tagName: "DIV",
  parentElement: null,
  scrollTop: 0,
  scrollHeight: 100,
  clientHeight: 100,
  ...overrides,
});

/** A long conversation scrolled away from its start, with a row and a button in it. */
const conversation = () => {
  const viewport = node({ scrollTop: 4000, scrollHeight: 9000, clientHeight: 800 });
  const row = node({ parentElement: viewport });
  const button = node({ tagName: "BUTTON", parentElement: row });
  return { viewport, row, button };
};

const home = (target: HomeKeyNode | null, overrides: Partial<HomeKeyEvent> = {}): HomeKeyEvent => ({
  key: "Home",
  defaultPrevented: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  target,
  ...overrides,
});

test("Home on a control inside a scrolled conversation jumps to its start", () => {
  const { viewport, button } = conversation();
  expect(shouldJumpToStart(home(button), viewport, false)).toBe(true);
  expect(shouldJumpToStart(home(button, { key: "End" }), viewport, false)).toBe(false);
  expect(shouldJumpToStart(home(button, { defaultPrevented: true }), viewport, false)).toBe(false);
  expect(shouldJumpToStart(home(button, { ctrlKey: true }), viewport, false)).toBe(false);
  expect(shouldJumpToStart(home(button, { shiftKey: true }), viewport, false)).toBe(false);
});

test("Home after clicking message text jumps only when the click was in the conversation", () => {
  const { viewport } = conversation();
  const body = node({ tagName: "BODY" });
  expect(shouldJumpToStart(home(body), viewport, true)).toBe(true);
  expect(shouldJumpToStart(home(body), viewport, false)).toBe(false);
});

test("a scrolled box inside the conversation keeps Home for itself", () => {
  const { viewport, row } = conversation();
  const output = node({ parentElement: row, scrollTop: 120, scrollHeight: 2000, clientHeight: 256 });
  expect(shouldJumpToStart(home(output), viewport, true)).toBe(false);
  const link = node({ tagName: "A", parentElement: output });
  expect(shouldJumpToStart(home(link), viewport, true)).toBe(false);
  // At its own start, the box passes Home on, as the browser does.
  output.scrollTop = 0;
  expect(shouldJumpToStart(home(link), viewport, true)).toBe(true);
});

test("a conversation with nothing to scroll, or already at its start, leaves Home alone", () => {
  const { viewport, button } = conversation();
  viewport.scrollTop = 0;
  expect(shouldJumpToStart(home(button), viewport, true)).toBe(false);
  viewport.scrollTop = 0;
  viewport.scrollHeight = 600;
  expect(shouldJumpToStart(home(button), viewport, true)).toBe(false);
});

test("text entry keeps Home; checkboxes and controls outside the conversation do not affect it", () => {
  const { viewport, row } = conversation();
  for (const target of [
    node({ tagName: "INPUT", type: "text", parentElement: row }),
    node({ tagName: "TEXTAREA", parentElement: row }),
    node({ tagName: "DIV", isContentEditable: true, parentElement: row }),
  ]) {
    expect(shouldJumpToStart(home(target), viewport, true)).toBe(false);
  }
  expect(
    shouldJumpToStart(home(node({ tagName: "INPUT", type: "checkbox", parentElement: row })), viewport, false),
  ).toBe(true);
  expect(shouldJumpToStart(home(node({ tagName: "BUTTON" })), viewport, true)).toBe(false);
});
