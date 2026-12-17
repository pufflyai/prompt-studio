import { afterEach, expect, test } from "bun:test";
import { $createLinkNode } from "@lexical/link";
import { $createParagraphNode, $createTextNode, $getRoot, CLICK_COMMAND } from "lexical";
import { createHeadlessEditor } from "../../transformers/markdown-transformers-test-utils";
import { registerLinkActivation } from "./link-activation";

const canvasLink = "/projects/project-1/extensions/pstdio.canvas/canvases/design?resource=abc";
const globals = globalThis as { window?: unknown };
const previousWindow = globals.window;
afterEach(() => {
  globals.window = previousWindow;
});

const click = (
  href: string,
  opener: (href: string) => boolean,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean } = {},
) => {
  const browserOpened: string[] = [];
  globals.window = { open: (url: string) => browserOpened.push(url) };
  const editor = createHeadlessEditor();
  registerLinkActivation(editor, () => opener);
  editor.update(
    () => {
      const text = $createTextNode("Open Canvas");
      $getRoot().append($createParagraphNode().append($createLinkNode(href).append(text)));
      text.select(2, 2);
    },
    { discrete: true },
  );
  let prevented = false;
  let handled = false;
  const event = {
    metaKey: false,
    ctrlKey: false,
    ...modifiers,
    preventDefault: () => (prevented = true),
  } as unknown as MouseEvent;
  editor.update(
    () => {
      handled = editor.dispatchCommand(CLICK_COMMAND, event);
    },
    { discrete: true },
  );
  return { handled, prevented, browserOpened };
};

test.each([
  { metaKey: true },
  { ctrlKey: true },
])("Cmd/Ctrl+click on an internal page link opens it in the host instead of a browser window: %o", (modifiers) => {
  const opened: string[] = [];
  const result = click(canvasLink, (href) => opened.push(href) > 0, modifiers);
  expect(opened).toEqual([canvasLink]);
  expect(result).toEqual({ handled: true, prevented: true, browserOpened: [] });
});

test("Cmd+click on a link the host does not claim still opens a browser tab", () => {
  const result = click("https://example.com/", () => false, { metaKey: true });
  expect(result).toEqual({ handled: true, prevented: false, browserOpened: ["https://example.com/"] });
});

test("a plain click only places the cursor", () => {
  const opened: string[] = [];
  const result = click(canvasLink, (href) => opened.push(href) > 0);
  expect(opened).toEqual([]);
  expect(result).toEqual({ handled: false, prevented: false, browserOpened: [] });
});
