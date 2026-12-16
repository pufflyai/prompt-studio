import { expect, test } from "bun:test";
import { $createTextNode, $getRoot, $isParagraphNode } from "lexical";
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
