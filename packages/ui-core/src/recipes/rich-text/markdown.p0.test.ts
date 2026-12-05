import { expect, test } from "bun:test";
import { protectMarkdown } from "./markdown";

test("Markdown tables are preserved as raw source while the surrounding text stays editable", () => {
  const table = "| Status | Detail |\n| -- | --- |\n| Ready | Keep  spacing |";
  const { markdown, blocks } = protectMarkdown(`## Overview\n\n${table}\n\nNext step`);
  expect([...blocks.values()]).toEqual([table]);
  expect(markdown).toContain("## Overview");
  expect(markdown).toContain("Next step");
  expect(markdown).not.toContain("Keep  spacing");
});

test("Markdown-looking text in code and existing placeholder text stay intact", () => {
  const source = "PSTDIOOPAQUE0END\n\n```text\n| not a table |\n```";
  const { markdown, blocks } = protectMarkdown(source);
  expect(markdown).toBe(source);
  expect(blocks.size).toBe(0);
});

test("Setext headings, tilde fences and nested lists retain their source when surrounding text is edited", () => {
  const heading = "Release notes\n-------------";
  const code = "~~~bash\nprintf '%s' test\n~~~";
  const nested = "- Review\n   - Check keyboard focus";
  const source = [heading, code, nested, "Edit here"].join("\n\n");
  const { blocks, markdown } = protectMarkdown(source);
  expect([...blocks.values()]).toEqual([heading, code, nested]);
  expect(markdown).toContain("Edit here");
});

test("hard breaks and multi-paragraph quotes retain their Markdown syntax", () => {
  const spaceBreak = "A  \nB";
  const slashBreak = "C\\\nD";
  const quote = "> One paragraph\n>\n> Another paragraph";
  const { blocks } = protectMarkdown([spaceBreak, slashBreak, quote].join("\n\n"));
  expect([...blocks.values()]).toEqual([spaceBreak, slashBreak, quote]);
});
