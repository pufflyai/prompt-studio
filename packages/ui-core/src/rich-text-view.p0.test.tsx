import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownView } from "./rich-text-view";

test("reference definitions work across Markdown blocks and unresolved image sources retain their descriptions", () => {
  const view = renderToStaticMarkup(
    <MarkdownView text={"See [release][r].\n\n![Build](./build.png)"} definitions={"[r]: https://example.com"} />,
  );
  expect(view).toContain('href="https://example.com"');
  expect(view).toContain(">release</a>");
  expect(view).toContain(">Build</p>");
});
