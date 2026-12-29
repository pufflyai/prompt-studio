import { Box, Button } from "@chakra-ui/react";
import { TextQuote } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { readRangeText } from "./chat-quote-text";

export interface ChatQuoteTarget {
  /** False while the draft cannot change, such as during a pending question. */
  enabled: boolean;
  quote: (text: string) => void;
}

interface QuoteSelection {
  text: string;
  top: number;
  left: number;
}

// Enough room for the button and its gap above the selection.
const ACTION_HEIGHT = 40;
const ACTION_WIDTH = 96;

const readSelection = (container: Element) => {
  const selection = container.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const range = selection.getRangeAt(0).cloneRange();
  const findTranscript = (node: Node) => {
    const transcript = (node instanceof Element ? node : node.parentElement)?.closest("[data-chat-transcript]");
    return transcript && container.contains(transcript) ? transcript : undefined;
  };
  const transcript = findTranscript(range.startContainer);
  if (!transcript) return;
  if (!findTranscript(range.endContainer)) {
    // Triple-clicking the last paragraph ends the selection at the start of whatever follows the transcript.
    if (range.endOffset !== 0) return;
    range.setEnd(transcript, transcript.childNodes.length);
  }
  const text = readRangeText(range);
  return text ? { text, rect: range.getBoundingClientRect() } : undefined;
};

/** Offers to quote the text selected in the transcript. */
export const ChatQuoteAction = ({ target }: { target: ChatQuoteTarget | null }) => {
  const layer = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<QuoteSelection>();

  useEffect(() => {
    const element = layer.current;
    const container = element?.parentElement;
    const view = element?.ownerDocument.defaultView;
    if (!element || !container || !view) return;
    const { document } = view;
    let selecting = false;
    const update = () => {
      if (selecting) return;
      const selection = readSelection(container);
      if (!selection) return setSelected(undefined);
      const range = selection.rect;
      const frame = element.getBoundingClientRect();
      const above = range.top - frame.top - ACTION_HEIGHT;
      setSelected({
        text: selection.text,
        top: above >= 0 ? above : Math.min(range.bottom - frame.top + 4, frame.height - ACTION_HEIGHT),
        left: Math.max(0, Math.min(range.left - frame.left, frame.width - ACTION_WIDTH)),
      });
    };
    const start = (event: PointerEvent) => {
      if (element.contains(event.target as Node)) return;
      selecting = true;
      setSelected(undefined);
    };
    const finish = () => {
      if (!selecting) return;
      selecting = false;
      update();
    };
    document.addEventListener("selectionchange", update);
    container.addEventListener("scroll", update, true);
    view.addEventListener("pointerdown", start, true);
    view.addEventListener("pointerup", finish, true);
    view.addEventListener("pointercancel", finish, true);
    return () => {
      document.removeEventListener("selectionchange", update);
      container.removeEventListener("scroll", update, true);
      view.removeEventListener("pointerdown", start, true);
      view.removeEventListener("pointerup", finish, true);
      view.removeEventListener("pointercancel", finish, true);
    };
  }, []);

  return (
    <Box ref={layer} position="absolute" inset="0" overflow="hidden" pointerEvents="none" zIndex="2">
      {selected && target?.enabled && (
        <Box position="absolute" style={{ top: selected.top, left: selected.left }} pointerEvents="auto">
          <Button
            layerStyle="floatingBar"
            size="xs"
            variant="ghost"
            // Keep the text selected until it is quoted.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              layer.current?.ownerDocument.getSelection()?.removeAllRanges();
              setSelected(undefined);
              target.quote(selected.text);
            }}
          >
            <TextQuote />
            Quote
          </Button>
        </Box>
      )}
    </Box>
  );
};
