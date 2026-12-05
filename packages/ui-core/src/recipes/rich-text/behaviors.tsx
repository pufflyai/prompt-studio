import { CodeHighlightNode, CodeNode, registerCodeHighlighting } from "@lexical/code";
import { AutoLinkNode, LinkNode } from "@lexical/link";
import { ListItemNode, ListNode, registerCheckList } from "@lexical/list";
import { CHECK_LIST, type ElementTransformer, type Transformer } from "@lexical/markdown";
import type { InitialConfigType } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createHorizontalRuleNode,
  $isHorizontalRuleNode,
  HorizontalRuleNode,
} from "@lexical/react/LexicalHorizontalRuleNode";
import { HorizontalRulePlugin } from "@lexical/react/LexicalHorizontalRulePlugin";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import type { LexicalEditor } from "lexical";
import { type ComponentType, type ReactNode, useEffect } from "react";
import { MarkdownBlockNode, markdownTransformers } from "./markdown-block";

export interface RichTextBehavior {
  id: string;
  /** Node and transformer contributions are fixed for the lifetime of an editor. */
  nodes?: InitialConfigType["nodes"];
  transformers?: readonly Transformer[];
  register?: (editor: LexicalEditor) => (() => void) | undefined;
  Plugin?: ComponentType;
  Toolbar?: ComponentType;
  selectionAction?: { label: string; icon?: ReactNode; onSelect: (selectedText: string) => void };
}

const checklist: RichTextBehavior = {
  id: "checklist",
  transformers: [CHECK_LIST],
  register: registerCheckList,
};

const dividerTransformer: ElementTransformer = {
  type: "element",
  dependencies: [HorizontalRuleNode],
  regExp: /^(---|\*\*\*|___)\s?$/,
  export: (node) => ($isHorizontalRuleNode(node) ? "***" : null),
  replace: (parent) => {
    parent.replace($createHorizontalRuleNode());
  },
};

const divider: RichTextBehavior = {
  id: "divider",
  nodes: [HorizontalRuleNode],
  transformers: [dividerTransformer],
  Plugin: HorizontalRulePlugin,
};

const codeHighlighting: RichTextBehavior = {
  id: "code-highlight",
  register: (editor) => registerCodeHighlighting(editor),
};

export const resolveRichTextBehaviors = (behaviors: readonly RichTextBehavior[]) => {
  const configured = new Map(
    [checklist, divider, codeHighlighting, ...behaviors].map((behavior) => [behavior.id, behavior]),
  );
  return [...configured.values()];
};

export const richTextConfiguration = (behaviors: readonly RichTextBehavior[]) => {
  const all = resolveRichTextBehaviors(behaviors);
  return {
    nodes: [
      HeadingNode,
      QuoteNode,
      LinkNode,
      AutoLinkNode,
      ListNode,
      ListItemNode,
      CodeNode,
      CodeHighlightNode,
      MarkdownBlockNode,
      ...all.flatMap(({ nodes }) => nodes ?? []),
    ],
    transformers: [...all.flatMap(({ transformers }) => transformers ?? []), ...markdownTransformers],
  };
};

export const RichTextBehaviorPlugin = ({ behavior }: { behavior: RichTextBehavior }) => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => behavior.register?.(editor), [behavior, editor]);
  const Plugin = behavior.Plugin;
  return Plugin ? <Plugin /> : null;
};
