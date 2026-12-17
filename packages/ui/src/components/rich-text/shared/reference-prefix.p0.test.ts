import { expect, test } from "bun:test";
import { $createTextNode, $getRoot, $isParagraphNode, $isTextNode } from "lexical";
import { createMarkdownSourceDocument } from "./markdown-source-document";
import { $referencePrefix } from "./reference-prefix";
import { createHeadlessEditor } from "./transformers/markdown-transformers-test-utils";

test("Activity counts mentions in the submitted Markdown before the selected query", () => {
  const editor = createHeadlessEditor();
  const markdown = "`#T-1` and [see #T-1](https://example.com) then #T-1";
  const source = createMarkdownSourceDocument(markdown);
  let prefix: string | null = null;
  editor.update(
    () => {
      source.importToLexical();
      const paragraph = $getRoot().getLastChild();
      if (!$isParagraphNode(paragraph)) throw new Error("Missing paragraph");
      const query = $createTextNode("#T");
      paragraph.append($createTextNode(" and "), query, $createTextNode(" before #T-1"));
      prefix = $referencePrefix(query, () => source.exportFromLexical($getRoot()));
    },
    { discrete: true },
  );
  expect(prefix).toBe(`${markdown} and `);
});

test("a paste after formatted Activity text uses Markdown offsets before an identical alias", () => {
  const editor = createHeadlessEditor();
  const markdown = "**a** **b** **c** #RP-6";
  const source = createMarkdownSourceDocument(markdown);
  let prefix: string | null = null;
  editor.update(() => source.importToLexical(), { discrete: true });
  editor.update(
    () => {
      const text = $getRoot().getLastDescendant();
      if (!$isTextNode(text)) throw new Error("Missing text");
      prefix = $referencePrefix(text, () => source.exportFromLexical($getRoot()), text.getTextContentSize());
    },
    { discrete: true },
  );
  expect(prefix).toBe(markdown);
  expect(editor.getEditorState().read(() => source.exportFromLexical($getRoot()))).toBe(markdown);
});
