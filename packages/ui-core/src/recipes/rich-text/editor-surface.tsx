import { $convertToMarkdownString, type Transformer } from "@lexical/markdown";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { TabIndentationPlugin } from "@lexical/react/LexicalTabIndentationPlugin";
import { $addUpdateTag } from "lexical";
import { useEffect, useRef, useState } from "react";
import {
  type RichTextBehavior,
  RichTextBehaviorPlugin,
  resolveRichTextBehaviors,
  richTextConfiguration,
} from "./behaviors";
import { safeLink } from "./markdown";
import { $loadMarkdown } from "./markdown-block";
import { SelectionToolbar } from "./selection-toolbar";

const loadTag = "pstdio-editor-load";

const SyncMarkdown = ({
  value,
  onChange,
  transformers,
}: {
  value: string;
  onChange: (value: string) => void;
  transformers: Transformer[];
}) => {
  const [editor] = useLexicalComposerContext();
  const current = useRef(value);
  useEffect(() => {
    if (value === current.current) return;
    current.current = value;
    editor.update(() => $loadMarkdown(value, transformers), { tag: loadTag });
  }, [editor, value, transformers]);
  return (
    <OnChangePlugin
      ignoreSelectionChange
      ignoreHistoryMergeTagChange={false}
      onChange={(state, _editor, tags) => {
        if (tags.has(loadTag)) return;
        const markdown = state.read(() => $convertToMarkdownString(transformers));
        if (markdown === current.current) return;
        current.current = markdown;
        onChange(markdown);
      }}
    />
  );
};

export const RichEditorSurface = ({
  label,
  value,
  onChange,
  behaviors,
  focusOutline,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  behaviors: readonly RichTextBehavior[];
  focusOutline: boolean;
}) => {
  const [configuration] = useState(() => richTextConfiguration(behaviors));
  const activeBehaviors = resolveRichTextBehaviors(behaviors);
  return (
    <LexicalComposer
      initialConfig={{
        namespace: "pstdio-rich-text",
        nodes: configuration.nodes,
        theme: {
          text: { bold: "pstdio-rich-bold", italic: "pstdio-rich-italic", code: "pstdio-rich-code" },
          code: "pstdio-rich-code-block",
          codeHighlight: {
            keyword: "pstdio-rich-code-keyword",
            string: "pstdio-rich-code-string",
            comment: "pstdio-rich-code-comment",
            number: "pstdio-rich-code-number",
          },
          link: "pstdio-rich-link",
          list: {
            checklist: "pstdio-rich-checklist",
            listitemChecked: "pstdio-rich-checked",
            listitemUnchecked: "pstdio-rich-unchecked",
          },
        },
        editorState: () => {
          $addUpdateTag(loadTag);
          $loadMarkdown(value, configuration.transformers);
        },
        onError: (error) => {
          throw error;
        },
      }}
    >
      <RichTextPlugin
        contentEditable={
          <ContentEditable
            aria-label={label}
            className="pstdio-rich-content"
            data-focus-outline={focusOutline || undefined}
          />
        }
        ErrorBoundary={LexicalErrorBoundary}
      />
      <SelectionToolbar behaviors={activeBehaviors} />
      <HistoryPlugin />
      <ListPlugin />
      <LinkPlugin validateUrl={safeLink} />
      <TabIndentationPlugin maxIndent={7} />
      <MarkdownShortcutPlugin transformers={configuration.transformers} />
      {activeBehaviors.map((behavior) => (
        <RichTextBehaviorPlugin key={behavior.id} behavior={behavior} />
      ))}
      <SyncMarkdown value={value} onChange={onChange} transformers={configuration.transformers} />
    </LexicalComposer>
  );
};
