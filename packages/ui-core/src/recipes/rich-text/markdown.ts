import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

export const safeLink = (url: string) => /^(?:https?:|mailto:|#|\/(?![/\\]))/i.test(url);

export const parseMarkdown = (value: string) =>
  fromMarkdown(value, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

const sourceTypes = new Set([
  "table",
  "html",
  "image",
  "definition",
  "footnoteDefinition",
  "footnoteReference",
  "linkReference",
  "imageReference",
  "delete",
  "break",
]);
type MarkdownNode = ReturnType<typeof parseMarkdown>["children"][number];

const sourceOf = (node: MarkdownNode, source: string) => {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start === undefined || end === undefined ? "" : source.slice(start, end);
};

const requiresSource = (node: MarkdownNode, source: string, insideList = false): boolean => {
  if (sourceTypes.has(node.type)) return true;
  if (node.type === "heading" && !/^\s{0,3}#{1,6}(?:[ \t]|$)/.test(sourceOf(node, source))) return true;
  if (node.type === "code" && /^\s{0,3}~{3,}/.test(sourceOf(node, source))) return true;
  if (node.type === "list" && insideList) return true;
  if (node.type === "blockquote" && node.children.length > 1) return true;
  return (
    "children" in node &&
    node.children.some((child) => requiresSource(child, source, insideList || node.type === "list"))
  );
};

export const protectMarkdown = (source: string) => {
  const nodes = parseMarkdown(source).children;
  const ranges = nodes.filter((node) => requiresSource(node, source));
  const definitions = nodes
    .filter((node) => node.type === "definition")
    .map((node) => sourceOf(node, source))
    .join("\n");
  const blocks = new Map<string, string>();
  let prefix = "PSTDIOOPAQUE";
  while (source.includes(prefix)) prefix += "X";
  let markdown = "";
  let previous = 0;
  for (const node of ranges) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) continue;
    const marker = `${prefix}${blocks.size}END`;
    blocks.set(marker, source.slice(start, end));
    markdown += `${source.slice(previous, start)}\n\n${marker}\n\n`;
    previous = end;
  }
  return { markdown: markdown + source.slice(previous), blocks, definitions };
};
