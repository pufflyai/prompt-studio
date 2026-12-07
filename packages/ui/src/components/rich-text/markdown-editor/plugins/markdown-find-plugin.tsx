import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "../../theme/markdown-editor-presentation.css";
import { findMarkdownRanges, paintMarkdownRanges, revealMarkdownRange } from "./markdown-find-ranges";

export const MarkdownFindPlugin = () => {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const find = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(true);
        input.current?.focus();
        input.current?.select();
      }
    };
    return editor.registerRootListener((root, previous) => {
      previous?.removeEventListener("keydown", find);
      root?.addEventListener("keydown", find);
    });
  }, [editor]);

  useEffect(() => {
    if (!open) return;
    const refresh = () => {
      const root = editor.getRootElement();
      setMatches(root ? findMarkdownRanges(root, query) : []);
    };
    refresh();
    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size || dirtyLeaves.size) refresh();
    });
  }, [editor, open, query]);

  const activeIndex = matches.length ? Math.min(index, matches.length - 1) : 0;
  useEffect(() => {
    if (open) return paintMarkdownRanges("markdown-find", matches);
  }, [matches, open]);
  useEffect(() => {
    const range = matches[activeIndex];
    if (!open || !range) return;
    revealMarkdownRange(range);
    return paintMarkdownRanges("markdown-find-active", [range], 1);
  }, [activeIndex, matches, open]);

  const move = (direction: number) => {
    if (matches.length) setIndex((activeIndex + direction + matches.length) % matches.length);
  };
  const close = () => {
    setOpen(false);
    editor.getRootElement()?.focus({ preventScroll: true });
  };
  if (!open) return null;
  const summary = matches.length ? `${activeIndex + 1} of ${matches.length}` : "No matches";

  return (
    <search
      className="pstdio-markdown-find"
      aria-label="Find in document"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <Input
        ref={input}
        autoFocus
        data-size="sm"
        aria-label="Find in document"
        placeholder="Find in document"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            move(event.shiftKey ? -1 : 1);
          }
        }}
      />
      <span role="status">{query ? summary : ""}</span>
      <Button data-size="xs" data-variant="ghost" onClick={() => move(-1)} disabled={matches.length === 0}>
        Previous
      </Button>
      <Button data-size="xs" data-variant="ghost" onClick={() => move(1)} disabled={matches.length === 0}>
        Next
      </Button>
      <Button data-size="sm" data-variant="ghost" aria-label="Close Find" onClick={close}>
        <X size={14} aria-hidden />
      </Button>
    </search>
  );
};
