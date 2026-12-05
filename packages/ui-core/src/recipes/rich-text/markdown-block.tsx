import { $convertFromMarkdownString, TRANSFORMERS, type Transformer } from "@lexical/markdown";
import {
  $applyNodeReplacement,
  $getRoot,
  DecoratorNode,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
} from "lexical";
import type { JSX } from "react";
import { MarkdownView } from "../../rich-text-view";
import { protectMarkdown } from "./markdown";

type SerializedMarkdownBlock = SerializedLexicalNode & { source: string; definitions?: string };

export class MarkdownBlockNode extends DecoratorNode<JSX.Element> {
  __source: string;
  __definitions?: string;
  static getType() {
    return "pstdio-markdown-block";
  }
  static clone(node: MarkdownBlockNode) {
    return new MarkdownBlockNode(node.__source, node.__key, node.__definitions);
  }
  static importJSON(node: SerializedMarkdownBlock) {
    return new MarkdownBlockNode(node.source, undefined, node.definitions);
  }

  constructor(source: string, key?: NodeKey, definitions?: string) {
    super(key);
    this.__source = source;
    this.__definitions = definitions;
  }
  exportJSON(): SerializedMarkdownBlock {
    return { ...super.exportJSON(), source: this.__source, definitions: this.__definitions };
  }
  createDOM() {
    return document.createElement("div");
  }
  updateDOM() {
    return false;
  }
  isInline() {
    return false;
  }
  getTextContent() {
    return this.__source;
  }
  decorate() {
    return (
      <section className="pstdio-rich-embedded-block" aria-label="Markdown block">
        <MarkdownView text={this.__source} definitions={this.__definitions} />
      </section>
    );
  }
}

const SOURCE_BLOCK: Transformer = {
  type: "element",
  dependencies: [MarkdownBlockNode],
  regExp: /(?!)^/,
  replace: () => false,
  export: (node: LexicalNode) => (node instanceof MarkdownBlockNode ? node.getTextContent() : null),
};

/** Preserve blocks that need source editing when the surrounding rich text changes. */
export const markdownTransformers = [SOURCE_BLOCK, ...TRANSFORMERS];

export const $loadMarkdown = (source: string, transformers = markdownTransformers) => {
  const { markdown, blocks, definitions } = protectMarkdown(source);
  $convertFromMarkdownString(markdown, transformers);
  if (!blocks.size) return;
  for (const child of $getRoot().getChildren()) {
    const value = blocks.get(child.getTextContent());
    if (value !== undefined) child.replace($applyNodeReplacement(new MarkdownBlockNode(value, undefined, definitions)));
  }
};
