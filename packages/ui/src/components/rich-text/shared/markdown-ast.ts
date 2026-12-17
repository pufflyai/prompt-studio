import type { Nodes, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown, gfmToMarkdown } from "mdast-util-gfm";
import { type InlineMath, mathToMarkdown } from "mdast-util-math";
import { type Handle, toMarkdown } from "mdast-util-to-markdown";
import { gfm } from "micromark-extension-gfm";
import { parseLegacyMath, parseLegacySource } from "./markdown-legacy-math";
import { dollarMath, legacyInlineMath, mathAst } from "./markdown-math-syntax";

const parserOptions = {
  extensions: [gfm(), dollarMath],
  mdastExtensions: [gfmFromMarkdown(), mathAst],
};

const nativeMathSerializer = mathToMarkdown();
const toDollarMath = nativeMathSerializer.handlers?.inlineMath;
if (!toDollarMath) throw new Error("Markdown's inline math serializer is missing");

const canUseLegacyDelimiter = (value: string) =>
  value.trim() && !/[\r\n`]|\\[()[\]]|\\$/.test(value) && !/(?:^|[^\\])(?:\\\\)*\$/.test(value);

const toInlineMath: Handle = (node: InlineMath, parent, state, info) => {
  const activeIndex = state.indexStack.at(-1) ?? 0;
  // The serializer also calls the next node's handler to inspect its first character.
  const index = parent?.children[activeIndex] === node ? activeIndex : activeIndex + 1;
  const previous = parent?.children[index - 1];
  const next = parent?.children[index + 1];

  if (previous?.type !== "inlineMath" && next?.type !== "inlineMath") return toDollarMath(node, parent, state, info);
  if (canUseLegacyDelimiter(node.value)) {
    const value = /^ .* $/s.test(node.value) ? ` ${node.value} ` : node.value;
    return `\\(${value}\\)`;
  }

  // Retain dollar syntax for expressions that already contain a legacy delimiter.
  const delimiterGap = next?.type === "inlineMath" && !canUseLegacyDelimiter(next.value) ? " " : "";
  return toDollarMath(node, parent, state, info) + delimiterGap;
};

const serializerOptions = {
  bullet: "-" as const,
  emphasis: "*" as const,
  extensions: [
    gfmToMarkdown(),
    { ...nativeMathSerializer, handlers: { ...nativeMathSerializer.handlers, inlineMath: toInlineMath } },
  ],
  fence: "`" as const,
  fences: true,
  listItemIndent: "one" as const,
  rule: "-" as const,
  strong: "*" as const,
};

// A standalone opening tag can swallow the following lines as one HTML block.
// Chat treats angle brackets literally, keeping code, links and autolinks in the Markdown grammar.
const markdownParser = (literalHtml: boolean) => (markdown: string, matches?: ReadonlyMap<number, number>) =>
  fromMarkdown(markdown, {
    ...parserOptions,
    extensions: [
      ...parserOptions.extensions,
      ...(literalHtml ? [{ disable: { null: ["htmlFlow", "htmlText"] } }] : []),
      ...(matches ? [legacyInlineMath(matches)] : []),
    ],
  });
const parseDocument = markdownParser(false);
const parseChat = markdownParser(true);

export const parseMarkdownSource = (markdown: string) => parseLegacySource(markdown, parseDocument).tree;

// Source edits must preserve entire links, including their labels, and literal
// content. Use original offsets even when the renderer normalizes legacy math.
export const markdownLiteralRanges = (markdown: string, literalHtml = false) => {
  const { tree, displays } = parseLegacySource(markdown, literalHtml ? parseChat : parseDocument);
  const ranges: { start: number; end: number; type: string }[] = [];
  let display = 0;
  const appendDisplay = () => ranges.push({ ...displays[display++]!, type: "math" });
  const visit = (node: Nodes) => {
    if ("children" in node && node.type !== "link" && node.type !== "linkReference") {
      node.children.forEach(visit);
      return;
    }
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type === "text" || start === undefined || end === undefined) return;
    // A display formula can contain what looks like a link in the unnormalized source.
    while (display < displays.length && displays[display]!.end <= start) appendDisplay();
    if (displays[display] && displays[display]!.start < end) return;
    ranges.push({ start, end, type: node.type });
  };
  visit(tree);
  while (display < displays.length) appendDisplay();
  return ranges;
};

export const parseMarkdown = (markdown: string, literalHtml = false) =>
  parseLegacyMath(markdown, literalHtml ? parseChat : parseDocument);

export const serializeMarkdownAst = (tree: Root) => toMarkdown(tree, serializerOptions).trimEnd();

export const serializeMarkdownBlock = (node: RootContent) => serializeMarkdownAst({ type: "root", children: [node] });

export const serializeMarkdownInline = (children: PhrasingContent[]) => {
  const paragraph: Paragraph = { type: "paragraph", children };
  return serializeMarkdownBlock(paragraph);
};

export const parseMarkdownInline = (markdown: string) => {
  const tree = parseMarkdown(markdown);
  const first = tree.children[0];

  return first?.type === "paragraph" || first?.type === "heading" ? first.children : [];
};
