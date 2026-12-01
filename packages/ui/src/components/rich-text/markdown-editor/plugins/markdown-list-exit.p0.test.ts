import { expect, test } from "bun:test";
import { $createListItemNode, $createListNode, $isListItemNode, type ListItemNode } from "@lexical/list";
import {
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type ElementNode,
  type LexicalNode,
} from "lexical";
import { exportLexicalToMarkdown, importMarkdownToLexical } from "../../shared/markdown-codec";
import { createHeadlessEditor } from "../../shared/transformers/markdown-transformers-test-utils";
import { $exitListAtSelection } from "./markdown-list-exit";

const $findItem = (node: LexicalNode, text: string): ListItemNode | undefined => {
  if (
    $isListItemNode(node) &&
    node.getChildren().some((child) => $isTextNode(child) && child.getTextContent() === text)
  )
    return node;
  if (!("getChildren" in node) || typeof node.getChildren !== "function") return undefined;
  for (const child of node.getChildren() as LexicalNode[]) {
    const found = $findItem(child, text);
    if (found) return found;
  }
  return undefined;
};

/** Places the caret in the item with `text` at `offset`, exits the list, then types `typed`. */
const exitAndType = (markdown: string, text: string, offset: number, typed: string) => {
  const editor = createHeadlessEditor();
  let result = "";
  editor.update(
    () => {
      importMarkdownToLexical(markdown);
      const item = $findItem($getRoot(), text);
      if (!item) throw new Error(`No list item "${text}"`);
      item.getFirstChildOrThrow().select(offset, offset);
      expect($exitListAtSelection()).toBe(true);
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("Expected a caret after leaving the list");
      selection.insertText(typed);
    },
    { discrete: true },
  );
  editor.read(() => {
    result = exportLexicalToMarkdown($getRoot());
  });
  return result.trim();
};

test("Shift+Enter at the end of the last checklist item starts a plain paragraph", () => {
  expect(exitAndType("- [ ] Buy milk", "Buy milk", 8, "Next")).toBe("- [ ] Buy milk\n\nNext");
});

test("Shift+Enter between checklist items splits the list around a plain paragraph", () => {
  expect(exitAndType("- [ ] First\n- [x] Second", "First", 5, "Next")).toBe("- [ ] First\n\nNext\n\n- [x] Second");
});

test("Shift+Enter mid-item moves the rest of the line into the paragraph", () => {
  expect(exitAndType("- [ ] Groceries", "Groceries", 7, "")).toBe("- [ ] Groceri\n\nes");
});

test("Shift+Enter in a nested checklist item leaves every list level", () => {
  const markdown = exitAndType("- [ ] Parent\n  - [ ] Child", "Child", 5, "Next");
  expect(markdown.endsWith("\n\nNext")).toBe(true);
  expect(markdown).toContain("Child");
  expect(markdown.split("\n").at(-1)).toBe("Next");
});

const roundTrip = (markdown: string) => {
  const editor = createHeadlessEditor();
  let result = "";
  editor.update(() => importMarkdownToLexical(markdown), { discrete: true });
  editor.read(() => {
    result = exportLexicalToMarkdown($getRoot());
  });
  return result.trim();
};

test("Shift+Enter on a parent item keeps its nested items under it", () => {
  const list = "- [ ] Parent\n  - [ ] Child";
  expect(exitAndType(list, "Parent", 6, "Next")).toBe(`${roundTrip(list)}\n\nNext`);
});

test("Shift+Enter in a nested item keeps its siblings with their parent", () => {
  const nested = "- [ ] Parent\n  - [ ] Child\n  - [ ] Sibling";
  expect(exitAndType(`${nested}\n- [ ] After`, "Child", 5, "Next")).toBe(`${roundTrip(nested)}\n\nNext\n\n- [ ] After`);
});

test("a selection that starts above the list leaves the document to the default line break", () => {
  const editor = createHeadlessEditor();
  let handled = true;
  let markdown = "";
  editor.update(
    () => {
      importMarkdownToLexical("Intro\n\n- [ ] Item");
      const item = $findItem($getRoot(), "Item")!.getFirstChildOrThrow();
      const intro = $getRoot().getFirstChildOrThrow<ElementNode>().getFirstChildOrThrow();
      const selection = $createRangeSelection();
      selection.anchor.set(item.getKey(), 2, "text");
      selection.focus.set(intro.getKey(), 2, "text");
      $setSelection(selection);
      handled = $exitListAtSelection();
    },
    { discrete: true },
  );
  editor.read(() => {
    markdown = exportLexicalToMarkdown($getRoot()).trim();
  });
  expect(handled).toBe(false);
  expect(markdown).toBe(roundTrip("Intro\n\n- [ ] Item"));
});

test("Shift+Enter keeps nested items under their parent when Lexical wraps them in their own item", () => {
  const editor = createHeadlessEditor();
  let markdown = "";
  editor.update(
    () => {
      const child = $createListItemNode(false).append($createTextNode("Child"));
      const sibling = $createListItemNode(false).append($createTextNode("Sibling"));
      const parent = $createListItemNode(false).append($createTextNode("Parent"));
      const wrapper = $createListItemNode().append($createListNode("check").append(child, sibling));
      $getRoot().append($createListNode("check").append(parent, wrapper));
      child.getFirstChildOrThrow().select(5, 5);
      expect($exitListAtSelection()).toBe(true);
      const selection = $getSelection();
      if ($isRangeSelection(selection)) selection.insertText("Next");
    },
    { discrete: true },
  );
  editor.read(() => {
    markdown = exportLexicalToMarkdown($getRoot()).trim();
  });
  expect(markdown).toBe(`${roundTrip("- [ ] Parent\n  - [ ] Child\n  - [ ] Sibling")}\n\nNext`);
});
