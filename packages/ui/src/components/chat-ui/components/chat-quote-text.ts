const paragraphs = "p, h1, h2, h3, h4, h5, h6, pre, blockquote, ul, ol, table, [data-chat-message-list-item]";

/** Line breaks that set an element apart: none in a line, one between list items and rows, two between paragraphs. */
const lineBreaks = (element: Element, display: string, inline: boolean) => {
  if (inline || display.startsWith("inline") || display === "contents" || display === "table-cell") return 0;
  return element.matches(paragraphs) && !element.parentElement?.closest("li") ? 2 : 1;
};

const selectedPart = (node: Node, range: Range) => {
  const start = node === range.startContainer ? range.startOffset : 0;
  const end = node === range.endContainer ? range.endOffset : undefined;
  const value = (node.textContent ?? "").slice(start, end);
  const { parentElement } = node;
  if (parentElement && getComputedStyle(parentElement).whiteSpace.startsWith("pre")) return value;
  return value.replace(/\s+/g, " ");
};

/**
 * Reads the text people see in a range. `Selection.toString()` also breaks the line around every
 * file and resource link, because each link is a small box inside its line.
 */
export const readRangeText = (range: Range) => {
  let text = "";
  let breaks = 0;
  const write = (value: string) => {
    // Space between blocks is layout, not text.
    if (!value || (breaks && !value.trim())) return;
    if (text && breaks) text = text.trimEnd() + "\n".repeat(breaks);
    breaks = 0;
    text += value;
  };
  const visitElement = (element: Element, inline: boolean) => {
    const { display, userSelect, visibility } = getComputedStyle(element);
    if (display === "none" || userSelect === "none" || visibility === "hidden") return;
    const around = lineBreaks(element, display, inline);
    breaks = Math.max(breaks, around);
    // Links and table cells hold blocks, but stay within their line.
    const isCell = display === "table-cell";
    for (const child of element.childNodes) visit(child, inline || isCell || display.startsWith("inline-"));
    if (isCell) write(" ");
    breaks = Math.max(breaks, around);
  };
  const visit = (node: Node, inline: boolean) => {
    if (!range.intersectsNode(node)) return;
    if (node instanceof Text) write(selectedPart(node, range));
    else if (node instanceof HTMLBRElement) text += "\n";
    else if (node instanceof Element) visitElement(node, inline);
  };
  visit(range.commonAncestorContainer, false);
  return text.replace(/\n{3,}/g, "\n\n").trim();
};
