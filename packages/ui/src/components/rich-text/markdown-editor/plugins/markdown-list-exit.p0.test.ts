import { expect, test } from "bun:test";
import { $isListItemNode, type ListItemNode } from "@lexical/list";
import { $getRoot, $getSelection, $isRangeSelection, $isTextNode, type LexicalNode } from "lexical";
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
