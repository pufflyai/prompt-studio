import { expect, test } from "bun:test";
import { $createRangeSelection, $getRoot, $getSelection, $isRangeSelection, $setSelection } from "lexical";
import { exportLexicalToMarkdown, importMarkdownToLexical } from "../../shared/markdown-codec";
import { createHeadlessEditor } from "../../shared/transformers/markdown-transformers-test-utils";
import { $selectClickedBlock } from "./markdown-triple-click-plugin";

const typeOverSelection = (clicks: number) => {
  const editor = createHeadlessEditor();
  editor.update(
    () => {
      importMarkdownToLexical("Old text\n\n## Next heading");
      const [paragraph, heading] = $getRoot().getAllTextNodes();
      // What Chrome selects on a triple click on the paragraph.
      const selection = $createRangeSelection();
      selection.anchor.set(paragraph!.getKey(), 0, "text");
      selection.focus.set(heading!.getKey(), 0, "text");
      $setSelection(selection);
      $selectClickedBlock({ detail: clicks } as MouseEvent);
      const current = $getSelection();
      if ($isRangeSelection(current)) current.insertText("New text");
    },
    { discrete: true },
  );
  return editor.read(() => exportLexicalToMarkdown($getRoot()).trim());
};

test("text typed over a triple-clicked paragraph leaves the next heading alone", () => {
  expect(typeOverSelection(3)).toBe("New text\n\n## Next heading");
});

test("a dragged selection that reaches the next block keeps its end", () => {
  expect(typeOverSelection(1)).toBe("New textNext heading");
});
