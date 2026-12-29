import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import {
  $createTextNode,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  KEY_DOWN_COMMAND,
  PASTE_COMMAND,
} from "lexical";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type ReferenceSearch, ReferenceSearchContext } from "./reference-context";
import { ReferenceList } from "./reference-list";
import { $referencePrefix } from "./reference-prefix";
import { type ReferenceOption, type ReferenceResults, searchReferences } from "./reference-results";
import { $createResourceReferenceNode } from "./resource-reference-node";

type DraftProps = { readDraft?: () => string };
const ReferenceMenu = ({ search, readDraft }: DraftProps & { search: ReferenceSearch }) => {
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<ReferenceResults>();
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void searchReferences(query, search, controller.signal, setResults), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, search]);
  // Keep the last rows mounted, but never let Enter or Tab select a stale result.
  const pending = results?.query !== query || results.pending;
  const rows = results?.options ?? [];
  const [editor] = useLexicalComposerContext();
  // Chooses the highlighted row. Unset while the menu has nothing to choose yet.
  const pickRef = useRef<"hidden" | (() => void)>(undefined);
  useLayoutEffect(() => {
    if (query === null) return;
    // Lexical can take Enter only some time after it shows a row, and passes the key on until then.
    // Decide here instead, so an open search never sends the draft.
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event) => {
        const pick = pickRef.current;
        // Scrolling the token out of view hides the menu without ending the query.
        if (pick === "hidden") return false;
        if (event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
        if (event.key !== "Enter" && (event.key !== "Tab" || (!pending && !rows.length))) return false;
        event.preventDefault();
        event.stopImmediatePropagation();
        pick?.();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, pending, query, rows.length]);
  return (
    <LexicalTypeaheadMenuPlugin<ReferenceOption>
      options={pending ? [] : rows}
      commandPriority={COMMAND_PRIORITY_HIGH}
      onQueryChange={(next) => {
        if (pickRef.current === "hidden") pickRef.current = undefined;
        setQuery(next);
      }}
      onClose={() => {
        setQuery(null);
        setResults(undefined);
      }}
      triggerFn={(text) => {
        const token = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u.exec(text)?.[1];
        if (token === undefined) return null;
        return { leadOffset: text.length - token.length - 1, matchingString: token, replaceableString: `#${token}` };
      }}
      onSelectOption={(option, node, close) => {
        if (node) {
          const prefix = $referencePrefix(node, readDraft);
          if (prefix === null) return close();
          const { label, icon, target, select } = option.suggestion;
          const text = select(prefix, node.getTextContent());
          const reference = $createResourceReferenceNode({ text, icon, label, target });
          node.replace(reference);
          reference.insertAfter($createTextNode(" ")).selectEnd();
        }
        close();
      }}
      menuRenderFn={(anchor, { selectedIndex, setHighlightedIndex, selectOptionAndCleanUp }) =>
        anchor.current
          ? createPortal(
              <ReferenceList
                anchor={anchor}
                pickRef={pickRef}
                options={rows}
                pending={pending}
                more={pending ? undefined : results?.more}
                selectedIndex={selectedIndex}
                onHighlight={setHighlightedIndex}
                onSelect={selectOptionAndCleanUp}
              />,
              anchor.current,
            )
          : null
      }
    />
  );
};
export const ReferenceMenuPlugin = (props: DraftProps) => {
  const [editor] = useLexicalComposerContext();
  const references = useContext(ReferenceSearchContext);
  const search = references?.search;
  const beforePaste = references?.beforePaste;
  useEffect(() => {
    if (!beforePaste) return;
    // Identical prepends and appends produce the same string. Bound the common
    // prefix with the actual caret before Lexical inserts clipboard content.
    return editor.registerCommand(
      PASTE_COMMAND,
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
        const node = selection.anchor.getNode();
        if ($isTextNode(node) && node.isSimpleText()) {
          const prefix = $referencePrefix(node, props.readDraft, selection.anchor.offset);
          if (prefix !== null) beforePaste(prefix.length);
        }
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, beforePaste, props.readDraft]);
  return search ? <ReferenceMenu search={search} {...props} /> : null;
};
