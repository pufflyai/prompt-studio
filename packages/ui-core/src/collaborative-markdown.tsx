/** @jsxImportSource @emotion/react */
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Textarea } from "@ui-sdk/react/textarea";
import { useLayoutEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { row, stack } from "./components/layout";
import { parseMarkdown } from "./recipes/rich-text/markdown";
import { createMarkdownTextDocument } from "./recipes/rich-text/markdown-text-document";
import { MarkdownView } from "./rich-text-view";

export interface MarkdownSelection {
  anchor: Uint8Array;
  focus: Uint8Array;
}

export interface MarkdownParticipant {
  id: string;
  label: string;
  selection?: MarkdownSelection | null;
}

export interface CollaborativeMarkdownProps {
  document: Y.Doc;
  label: string;
  readOnly?: boolean;
  participants?: readonly MarkdownParticipant[];
  onSelectionChange?: (selection: MarkdownSelection | null) => void;
  onSourceSelection?: (selection: { start: number; end: number; text: string }) => void;
}

const encodeSelection = (input: HTMLTextAreaElement, text: Y.Text): MarkdownSelection => {
  const backwards = input.selectionDirection === "backward";
  const start = Y.createRelativePositionFromTypeIndex(text, input.selectionStart);
  const end = Y.createRelativePositionFromTypeIndex(text, input.selectionEnd);
  return {
    anchor: Y.encodeRelativePosition(backwards ? end : start),
    focus: Y.encodeRelativePosition(backwards ? start : end),
  };
};

const resolveSelection = (selection: MarkdownSelection, text: Y.Text) => {
  if (!text.doc) return null;
  try {
    const anchor = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(selection.anchor), text.doc);
    const focus = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(selection.focus), text.doc);
    if (anchor?.type !== text || focus?.type !== text) return null;
    return {
      start: Math.min(anchor.index, focus.index),
      end: Math.max(anchor.index, focus.index),
      direction: anchor.index > focus.index ? ("backward" as const) : ("forward" as const),
    };
  } catch {
    return null;
  }
};

type HeadingPart = { type: string; value?: string; children?: readonly HeadingPart[] };
const headingLabel = (node: HeadingPart): string => node.value ?? node.children?.map(headingLabel).join("") ?? "";

export const CollaborativeMarkdown = ({
  document,
  label,
  readOnly = false,
  participants = [],
  onSelectionChange,
  onSourceSelection,
}: CollaborativeMarkdownProps) => {
  const [source, setSource] = useState(() => document.getText("content").toString());
  const input = useRef<HTMLTextAreaElement>(null);
  const binding = useRef<ReturnType<typeof createMarkdownTextDocument>>(null);
  const pendingSelection = useRef<MarkdownSelection | null>(null);
  const composing = useRef(false);

  useLayoutEffect(() => {
    const editor = createMarkdownTextDocument(document, () => {
      const field = input.current;
      // React may batch several remote updates before replacing the visible source.
      if (
        !pendingSelection.current &&
        field &&
        field.ownerDocument.activeElement === field &&
        field.value === editor.text.toString()
      )
        pendingSelection.current = encodeSelection(field, editor.text);
    });
    binding.current = editor;
    setSource(editor.text.toString());
    const unsubscribe = editor.subscribe(setSource);
    return () => {
      unsubscribe();
      pendingSelection.current = null;
      composing.current = false;
      binding.current = null;
      editor.destroy();
    };
  }, [document]);

  useLayoutEffect(() => {
    const saved = pendingSelection.current;
    const field = input.current;
    const editor = binding.current;
    pendingSelection.current = null;
    if (!saved || !field || !editor || field.value !== source || field.ownerDocument.activeElement !== field) return;
    const position = resolveSelection(saved, editor.text);
    if (position) field.setSelectionRange(position.start, position.end, position.direction);
  }, [source]);

  const publishSelection = (field: HTMLTextAreaElement) => {
    const text = binding.current?.text;
    if (!text || composing.current) return;
    pendingSelection.current = null;
    const { selectionStart: start, selectionEnd: end, value } = field;
    onSelectionChange?.(encodeSelection(field, text));
    onSourceSelection?.({ start, end, text: value.slice(start, end) });
  };

  const headings = parseMarkdown(source).children.flatMap((node) =>
    node.type === "heading" && node.position?.start.offset !== undefined
      ? [{ label: headingLabel(node), offset: node.position.start.offset }]
      : [],
  );
  return (
    <section aria-label={label} css={stack}>
      <h3>{label}</h3>
      {participants.length > 0 && (
        <ul aria-label="Collaborators" css={[row, { padding: 0, margin: 0, listStyle: "none", flexWrap: "wrap" }]}>
          {participants.map((participant) => {
            const selection =
              participant.selection && resolveSelection(participant.selection, document.getText("content"));
            const line = selection ? source.slice(0, selection.start).split("\n").length : undefined;
            return (
              <li key={participant.id}>
                {participant.label}
                {line ? ` · Line ${line}` : ""}
              </li>
            );
          })}
        </ul>
      )}
      <Tabs defaultValue="source">
        <TabsList aria-label="Markdown presentation">
          <TabsTab value="source">Source</TabsTab>
          <TabsTab value="preview">Preview</TabsTab>
        </TabsList>
        <TabsPanel value="source" keepMounted>
          {headings.length > 0 && (
            <Menu>
              <MenuTrigger>Sections</MenuTrigger>
              <MenuContent>
                {headings.map(({ label: name, offset }) => (
                  <MenuItem
                    key={offset}
                    value={String(offset)}
                    onSelect={() => {
                      // Let the menu restore focus before moving it into the editor.
                      requestAnimationFrame(() => {
                        const field = input.current;
                        if (!field) return;
                        field.focus();
                        field.setSelectionRange(offset, offset);
                        publishSelection(field);
                      });
                    }}
                  >
                    {name}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          )}
          <Textarea
            ref={input}
            aria-label={label}
            value={source}
            readOnly={readOnly}
            rows={10}
            spellCheck={false}
            css={{ display: "block", inlineSize: "100%", fontFamily: "var(--ui-font-mono)" }}
            onChange={(event) => {
              const next = event.currentTarget.value;
              binding.current?.write(next);
              setSource(next);
            }}
            onCompositionStart={() => {
              composing.current = true;
              binding.current?.setComposing(true);
            }}
            onCompositionEnd={(event) => {
              const editor = binding.current;
              if (!editor) return;
              editor.write(event.currentTarget.value);
              pendingSelection.current = encodeSelection(event.currentTarget, editor.text);
              composing.current = false;
              editor.setComposing(false);
            }}
            onKeyDown={(event) => {
              if (readOnly || composing.current || !(event.metaKey || event.ctrlKey) || event.altKey) return;
              const editor = binding.current;
              if (!editor) return;
              const key = event.key.toLowerCase();
              if (key !== "z" && key !== "y") return;
              event.preventDefault();
              pendingSelection.current = encodeSelection(event.currentTarget, editor.text);
              if (key === "y" || event.shiftKey) editor.redo();
              else editor.undo();
            }}
            render={<textarea onSelect={(event) => publishSelection(event.currentTarget)} />}
            onBlur={() => onSelectionChange?.(null)}
          />
        </TabsPanel>
        <TabsPanel value="preview">
          <MarkdownView text={source} />
        </TabsPanel>
      </Tabs>
    </section>
  );
};
