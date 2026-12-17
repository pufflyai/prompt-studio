import {
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $isParagraphNode,
  $isTextNode,
  $nodesOfType,
  type LexicalEditor,
  type LexicalNode,
  TextNode,
} from "lexical";
import { $getTextContent } from "../prompt-input/utils";
import { createMarkdownSourcePoints } from "./markdown-source-points";
import type { ReferencePick, ReferencePicks } from "./reference-context";
import { $createResourceReferenceNode, ResourceReferenceNode } from "./resource-reference-node";

const replacePick = (node: LexicalNode, start: number, token: ReferencePick) => {
  if (!$isTextNode(node) || !node.isSimpleText() || !node.getTextContent().startsWith(token.text, start)) return node;
  const parts = node.splitText(start, start + token.text.length);
  parts[start ? 1 : 0]!.replace($createResourceReferenceNode(token));
  return parts.at(-1)!;
};

// Chat drafts use one newline per paragraph, including when a skill precedes a pick.
const walkPrompt = (visit: (node: LexicalNode, start: number, end: number) => void) => {
  let offset = 0;
  for (const paragraph of $getRoot().getChildren()) {
    if (!$isParagraphNode(paragraph)) return;
    for (const child of paragraph.getChildren()) {
      const end = offset + child.getTextContentSize();
      visit(child, offset, end);
      offset = end;
    }
    offset++;
  }
};

export const $restoreReferences = (picks: ReferencePicks) => {
  const tokens = picks($getTextContent($getRoot()));
  if (!tokens.length) return;
  let index = 0;
  walkPrompt((child, start, end) => {
    let next = child;
    let offset = start;
    while (index < tokens.length && tokens[index]!.offset < end) {
      const token = tokens[index++]!;
      next = replacePick(next, token.offset - offset, token);
      offset = token.offset + token.text.length;
    }
  });
};

// Restore right to left so a split leaves earlier offsets in the original node.
export const $restoreMarkdownReferences = (picks: ReferencePicks, text: string) => {
  const tokens = picks(text);
  if (!tokens.length) return;
  const points = createMarkdownSourcePoints($getRoot(), text);
  for (const token of tokens.reverse()) {
    // Map the first letter. A leading Markdown escape can occupy the hash boundary.
    const point = points.toPoint(token.offset + 1);
    const node = $getNodeByKey(point.key);
    if (node && point.type === "text") replacePick(node, point.offset - 1, token);
  }
};

export const $promptBadges = () => {
  const badges: ReferencePick[] = [];
  walkPrompt((node, offset) => {
    if (node instanceof ResourceReferenceNode) badges.push(node.pick(offset));
  });
  return badges;
};

export const $markdownBadges = (text: string) => {
  const nodes = $nodesOfType(ResourceReferenceNode);
  if (!nodes.length) return [];
  const points = createMarkdownSourcePoints($getRoot(), text);
  return nodes.map((node) => {
    const start = points.toSource({
      key: node.getParentOrThrow().getKey(),
      offset: node.getIndexWithinParent(),
      type: "element",
    });
    return node.pick(text[start] === "\\" ? start + 1 : start);
  });
};

// A label joined to surrounding text is no longer a complete chat mention.
// Drop the button in the same Lexical edit, before saving or submitting.
const checkBoundary = (node: LexicalNode | null) => {
  if (!(node instanceof ResourceReferenceNode)) return;
  const before = node.getPreviousSibling()?.getTextContent();
  const after = node.getNextSibling()?.getTextContent();
  if ((before && !/[\s(]$/.test(before)) || (after && /^[\p{L}\p{N}_-]/u.test(after)))
    node.replace($createTextNode(node.getTextContent()));
};

export const registerPromptReferenceBoundaries = (editor: LexicalEditor) => {
  const removeBadge = editor.registerNodeTransform(ResourceReferenceNode, checkBoundary);
  const removeText = editor.registerNodeTransform(TextNode, (node) => {
    checkBoundary(node.getPreviousSibling());
    checkBoundary(node.getNextSibling());
  });
  return () => {
    removeBadge();
    removeText();
  };
};
