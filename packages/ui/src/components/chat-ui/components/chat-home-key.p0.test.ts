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

/** A long conversation scrolled away from its start, with a row, a button and a scrolled tool output in it. */
const conversation = () => {
  const viewport = node({ scrollTop: 4000, scrollHeight: 9000, clientHeight: 800 });
  const row = node({ parentElement: viewport });
  const button = node({ tagName: "BUTTON", parentElement: row });
  const output = node({ parentElement: row, scrollTop: 120, scrollHeight: 2000, clientHeight: 256 });
  return { viewport, row, button, output };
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
  expect(shouldJumpToStart(home(button), viewport, null)).toBe(true);
  for (const overrides of [{ key: "End" }, { defaultPrevented: true }, { ctrlKey: true }, { shiftKey: true }]) {
    expect(shouldJumpToStart(home(button, overrides), viewport, null)).toBe(false);
  }
});

test("with focus on the page, Home follows the last press: message text jumps, a scrolled output keeps it", () => {
  const { viewport, row, output } = conversation();
  const body = node({ tagName: "BODY" });
  expect(shouldJumpToStart(home(body), viewport, node({ tagName: "P", parentElement: row }))).toBe(true);
  expect(shouldJumpToStart(home(body), viewport, null)).toBe(false);
  expect(shouldJumpToStart(home(body), viewport, node({ tagName: "SPAN", parentElement: output }))).toBe(false);
});

test("a focused scrolled box inside the conversation keeps Home until it is at its own start", () => {
  const { viewport, output } = conversation();
  const link = node({ tagName: "A", parentElement: output });
  expect(shouldJumpToStart(home(output), viewport, null)).toBe(false);
  expect(shouldJumpToStart(home(link), viewport, null)).toBe(false);
  output.scrollTop = 0;
  expect(shouldJumpToStart(home(link), viewport, null)).toBe(true);
});

test("a conversation with nothing to scroll, or already at its start, leaves Home alone", () => {
  const { viewport, button } = conversation();
  viewport.scrollTop = 0;
  expect(shouldJumpToStart(home(button), viewport, null)).toBe(false);
  viewport.scrollHeight = 600;
  expect(shouldJumpToStart(home(button), viewport, null)).toBe(false);
});

test("text entry keeps Home; checkboxes take part; controls outside the conversation are ignored", () => {
  const { viewport, row } = conversation();
  for (const target of [
    node({ tagName: "INPUT", type: "text", parentElement: row }),
    node({ tagName: "TEXTAREA", parentElement: row }),
    node({ tagName: "SELECT", parentElement: row }),
    node({ tagName: "DIV", isContentEditable: true, parentElement: row }),
  ]) {
    expect(shouldJumpToStart(home(target), viewport, null)).toBe(false);
  }
  const checkbox = node({ tagName: "INPUT", type: "checkbox", parentElement: row });
  expect(shouldJumpToStart(home(checkbox), viewport, null)).toBe(true);
  expect(shouldJumpToStart(home(node({ tagName: "BUTTON" })), viewport, null)).toBe(false);
});
