import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { $getRoot } from "lexical";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { createMarkdownSourceDocument } from "../markdown-source-document";
import { createHeadlessEditor } from "../transformers/markdown-transformers-test-utils";
import { $isDataTableNode } from "./DataTableNode";

test("the Markdown table retains its header and source while cell controls load", async () => {
  const editor = createHeadlessEditor();
  const markdown = "| Owner | City |\n| --- | --- |\n| Alice | London |";
  const source = createMarkdownSourceDocument(markdown);
  editor.update(() => source.importToLexical(), { discrete: true });
  const element = editor.read(() => {
    const table = $getRoot().getFirstChild();
    if (!$isDataTableNode(table)) throw new Error("Missing table");
    return <ChakraProvider value={psTheme}>{table.decorate(editor)}</ChakraProvider>;
  });
  const first = renderToStaticMarkup(element);
  expect(first).toContain('data-testid="markdown-table-node"');
  expect(first).toContain("Owner");
  expect(first).toContain("Alice");
  expect(first).toContain("London");
  expect(first).toContain('aria-busy="true"');
  expect(editor.read(() => source.exportFromLexical($getRoot()))).toBe(markdown);
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  const html = await new Response(stream).text();
  expect(html).toContain("Owner");
  expect(html).toContain("Alice");
  expect(html).toContain("London");
  expect(editor.read(() => source.exportFromLexical($getRoot()))).toBe(markdown);
});
