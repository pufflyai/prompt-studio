import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { $createTextNode, $getRoot, $getSelection, $setSelection, COMMAND_PRIORITY_HIGH } from "lexical";
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CommandMenu } from "../prompt-input/plugins/command-menu-plugin";
import { type ReferenceSearch, ReferenceSearchContext, type ReferenceSuggestion } from "./reference-context";

class ReferenceOption extends MenuOption {
  readonly command;
  readonly suggestion: ReferenceSuggestion;
  constructor(suggestion: ReferenceSuggestion) {
    super(suggestion.id);
    this.suggestion = suggestion;
    this.command = { name: suggestion.label, description: suggestion.description };
  }
}

const ReferenceMenu = ({ search }: { search: ReferenceSearch }) => {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<{ query: string; options: ReferenceOption[] }>();
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const items = await search(query, controller.signal).catch(() => []);
      if (!controller.signal.aborted) setResults({ query, options: items.map((item) => new ReferenceOption(item)) });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, search]);
  // The menu must not take Enter from the composer while a search is pending or empty.
  useEffect(() => {
    const root = editor.getRootElement();
    if (!results || !root?.contains(root.ownerDocument.activeElement)) return;
    editor.update(() => {
      const selection = $getSelection();
      if (selection) $setSelection(selection.clone());
    });
  }, [editor, results]);
  return (
    <LexicalTypeaheadMenuPlugin<ReferenceOption>
      options={results?.options ?? []}
      commandPriority={COMMAND_PRIORITY_HIGH}
      onQueryChange={() => {}}
      triggerFn={(text) => {
        const token = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u.exec(text)?.[1];
        setQuery(token ?? null);
        if (token === undefined || token !== results?.query || !results.options.length) return null;
        return { leadOffset: text.length - token.length - 1, matchingString: token, replaceableString: `#${token}` };
      }}
      onSelectOption={(option, node, close) => {
        if (node) {
          const nodes = $getRoot().getAllTextNodes();
          const prefix = nodes
            .slice(
              0,
              nodes.findIndex((part) => part.is(node)),
            )
            .map((part) => part.getTextContent())
            .join(" ");
          node.replace($createTextNode(`${option.suggestion.select(prefix)} `)).selectEnd();
        }
        close();
      }}
      menuRenderFn={(anchor, { options, selectedIndex, setHighlightedIndex, selectOptionAndCleanUp }) =>
        anchor.current
          ? createPortal(
              <CommandMenu
                anchor={anchor}
                options={options}
                selectedIndex={selectedIndex}
                onHighlight={setHighlightedIndex}
                onSelect={(_, index) => selectOptionAndCleanUp(options[index]!)}
              />,
              anchor.current,
            )
          : null
      }
    />
  );
};
export const ReferenceMenuPlugin = () => {
  const search = useContext(ReferenceSearchContext)?.search;
  return search ? <ReferenceMenu search={search} /> : null;
};
