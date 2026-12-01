import { expect, test } from "bun:test";
import { $createParagraphNode, $createTextNode, $getRoot, $getSelection, type ParagraphNode } from "lexical";
import { exportLexicalToMarkdown } from "../../shared/markdown-codec";
import { createHeadlessEditor } from "../../shared/transformers/markdown-transformers-test-utils";
import { $replaceSlashWithBlock } from "./slash-command-blocks";

test("the Divider slash command inserts a divider that saves as a Markdown thematic break", () => {
  const editor = createHeadlessEditor();
  let markdown = "";
  editor.update(
    () => {
      const query = $createTextNode("/divider");
      $getRoot().append($createParagraphNode().append($createTextNode("Before")), $createParagraphNode().append(query));
      $replaceSlashWithBlock(query, "divider");
    },
    { discrete: true },
  );
  editor.read(() => {
    markdown = exportLexicalToMarkdown($getRoot());
  });
  expect(markdown).toMatch(/^Before\n\n(\*\*\*|---|___)\s*$/);
});

test("Backspace after a divider keeps the next paragraph's text visible", () => {
  const editor = createHeadlessEditor();
  let markdown = "";
  editor.update(
    () => {
      const query = $createTextNode("/divider");
      $getRoot().append($createParagraphNode().append($createTextNode("Before")), $createParagraphNode().append(query));
      $replaceSlashWithBlock(query, "divider");
      const after = $getRoot().getLastChildOrThrow<ParagraphNode>();
      after.append($createTextNode("After"));
      after.selectStart();
      $getSelection()?.deleteCharacter(true);
    },
    { discrete: true },
  );
  editor.read(() => {
    markdown = exportLexicalToMarkdown($getRoot());
  });
  expect(markdown).toContain("After");
});
