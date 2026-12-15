import { Box, chakra, IconButton, Stack, Text } from "@chakra-ui/react";
import { ListIcon } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  PureComponent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Tooltip } from "@/components/primitives/tooltip";
import { useVirtualizer } from "@/utils/use-virtualizer";
import type { ChatMessageRow } from "./chat-message-rows";
import { getOutlineEntries, hasOutlineEntries } from "./chat-outline-entries";

export const ChatOutlineHost = ({
  enabled,
  onAvailable,
}: {
  enabled: boolean;
  onAvailable: (host: HTMLDivElement | null) => void;
}) => (enabled ? <Box ref={onAvailable} data-chat-outline-host="" /> : null);

interface ChatOutlineProps {
  host: HTMLElement;
  rows: ChatMessageRow[];
  active: number | null;
  onJump: (index: number) => void;
}

// The wide rail compresses long histories to fit more turns at a glance.
const outlineEntryPitch = { max: 16, min: 4 };

const outlineButtonIndex = (target: EventTarget | null) => {
  const button = target instanceof Element ? target.closest<HTMLButtonElement>("[data-outline-entry]") : null;
  if (button) return Number(button.dataset.outlineEntry);
};

export const ChatOutline = ({ host, rows, active, onJump }: ChatOutlineProps) => {
  const [selectedEntryId, setSelectedEntryId] = useState<string>();
  const [openedBy, setOpenedBy] = useState<"hover" | "activation" | null>(null);
  const open = openedBy !== null;
  const [{ height, compactPitch }, setLayout] = useState({ height: 0, compactPitch: 0 });
  const compact = compactPitch > 0;
  const closed = compact && !open;
  const entries = closed ? [] : getOutlineEntries(rows);
  const hasEntries = closed ? hasOutlineEntries(rows) : entries.length > 0;
  const outlineId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const outline = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = viewport.current;
    const button = trigger.current;
    if (!hasEntries || !element || !button) {
      setOpenedBy(null);
      return;
    }
    const update = () => {
      const height = element.clientHeight;
      const compactPitch = button.offsetHeight;
      if (!compactPitch) setOpenedBy(null);
      setLayout((layout) =>
        layout.height === height && layout.compactPitch === compactPitch ? layout : { height, compactPitch },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(button);
    update();
    return () => observer.disconnect();
  }, [hasEntries]);
  const pitch =
    compactPitch ||
    Math.max(outlineEntryPitch.min, Math.min(outlineEntryPitch.max, Math.floor(height / Math.max(1, entries.length))));
  const { virtualizer, virtualItems, totalSize } = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: entries.length,
    getScrollElement: () => viewport.current,
    getItemKey: (index) => entries[index].id,
    estimateSize: () => pitch,
    overscan: 4,
  });
  useLayoutEffect(() => {
    void pitch;
    virtualizer.measure();
  }, [pitch, virtualizer]);
  const pendingFocus = useRef<number | null>(null);
  const focusEntry = (index: number) => {
    const button = viewport.current?.querySelector<HTMLButtonElement>(`[data-outline-entry="${index}"]`);
    if (!button) return;
    button.focus({ preventScroll: true });
    pendingFocus.current = null;
  };
  useLayoutEffect(() => {
    if (pendingFocus.current !== null) focusEntry(pendingFocus.current);
  });
  const scrollAndFocusEntry = (index: number) => {
    pendingFocus.current = index;
    virtualizer.scrollToIndex(index, { align: "auto" });
    focusEntry(index);
  };
  const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
    const index = outlineButtonIndex(event.target);
    if (index === undefined) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = entries.length - 1;
    else if (event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey)) next = index - 1;
    else if (event.key === "ArrowDown" || event.key === "Tab") next = index + 1;
    else return;
    if (next < 0 || next >= entries.length) return;
    event.preventDefault();
    scrollAndFocusEntry(next);
  };
  const selectedEntry = selectedEntryId
    ? entries.findIndex((entry) => entry.index === active && entry.id === selectedEntryId)
    : -1;
  const activeEntry = selectedEntry >= 0 ? selectedEntry : entries.findIndex((entry) => entry.index === active);
  // Position a newly opened rail before Tab can transfer focus into it.
  useLayoutEffect(() => {
    const scroller = viewport.current;
    if (height > 0 && scroller && activeEntry >= 0 && !scroller.contains(scroller.ownerDocument.activeElement))
      virtualizer.scrollToIndex(activeEntry, { align: "auto" });
  }, [activeEntry, height, virtualizer]);

  useEffect(() => {
    const element = outline.current;
    if (!element || !open || !compact) return;
    const document = element.ownerDocument;
    const dismissOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      setOpenedBy(null);
      if (!element.contains(event.target as Node | null)) return;
      event.preventDefault();
      event.stopPropagation();
      trigger.current?.focus({ preventScroll: true });
    };
    const dismissOnOutsidePointer = (event: PointerEvent) => {
      if (!element.contains(event.target as Node | null)) setOpenedBy(null);
    };
    // An open entry tooltip consumes Escape during document capture, before React sees it.
    document.addEventListener("keydown", dismissOnEscape, true);
    document.addEventListener("pointerdown", dismissOnOutsidePointer);
    return () => {
      document.removeEventListener("keydown", dismissOnEscape, true);
      document.removeEventListener("pointerdown", dismissOnOutsidePointer);
    };
  }, [open, compact]);

  if (!hasEntries) return null;
  return createPortal(
    <Box
      ref={outline}
      data-chat-outline=""
      data-outline-open={open ? "" : undefined}
      style={{ "--chat-outline-height": `${entries.length * pitch}px` } as CSSProperties}
      onPointerLeave={(event) => {
        // Escape can leave the trigger focused on the next hover. A focused entry,
        // however, owns keyboard navigation even if the pointer first opened the list.
        const focus = openedBy === "hover" ? "[data-outline-entry]:focus-visible" : ":focus-visible";
        if (event.pointerType === "mouse" && !event.currentTarget.querySelector(focus)) setOpenedBy(null);
      }}
      onBlur={(event) => {
        // Scrollbar drags can clear the focused entry. Outside pointer presses are handled separately.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenedBy(null);
      }}
    >
      <IconButton
        ref={trigger}
        type="button"
        data-outline-trigger=""
        size="xs"
        variant="outline"
        aria-label="Show conversation outline"
        aria-controls={outlineId}
        aria-expanded={open}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setOpenedBy((current) => current ?? "hover");
        }}
        onClick={() => setOpenedBy((current) => (current === "activation" ? null : "activation"))}
        onKeyDown={(event) => {
          const scroller = viewport.current;
          if (
            !open ||
            !scroller ||
            event.key !== "Tab" ||
            event.shiftKey ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
            return;
          // Enter the current turn on first open, before ResizeObserver has
          // reported the new height. After scrolling, enter a visible turn.
          const opening = height !== scroller.clientHeight;
          const first = Math.min(entries.length - 1, Math.ceil(scroller.scrollTop / pitch));
          const last = Math.floor((scroller.scrollTop + scroller.clientHeight) / pitch) - 1;
          event.preventDefault();
          const enterActive = activeEntry >= 0 && (opening || (activeEntry >= first && activeEntry <= last));
          scrollAndFocusEntry(enterActive ? activeEntry : first);
        }}
      >
        <ListIcon />
      </IconButton>
      <Box
        as="nav"
        id={outlineId}
        data-outline-rail=""
        aria-label="Conversation outline"
        aria-live="off"
        onKeyDown={moveFocus}
        onClick={(event) => {
          const index = outlineButtonIndex(event.target);
          if (index === undefined) return;
          const entry = entries[index];
          setSelectedEntryId(entry.id);
          onJump(entry.index);
        }}
      >
        <ScrollArea
          viewportRef={viewport}
          w="full"
          h="full"
          minH="0"
          showVerticalScrollbar={compact}
          showHorizontalScrollbar={false}
        >
          <Box position="relative" style={{ height: totalSize, marginTop: Math.max(0, (height - totalSize) / 2) }}>
            {virtualItems.map((item) => {
              const entry = entries[item.index];
              return (
                <ChatOutlineItem
                  key={item.key}
                  start={item.start}
                  index={item.index}
                  prompt={entry.prompt}
                  reply={entry.reply}
                  pitch={pitch}
                  showLabel={compact}
                  active={activeEntry === item.index}
                />
              );
            })}
          </Box>
        </ScrollArea>
      </Box>
    </Box>,
    host,
  );
};

interface ChatOutlineButtonProps {
  index: number;
  prompt: string;
  reply?: string;
  pitch: number;
  showLabel: boolean;
  active: boolean;
}

// A streaming reply changes its own tooltip while earlier turns stay put.
class ChatOutlineItem extends PureComponent<ChatOutlineButtonProps & { start: number }> {
  render() {
    const { start, ...button } = this.props;
    return (
      <Box data-index={button.index} position="absolute" w="full" style={{ top: start }}>
        <ChatOutlineButton {...button} />
      </Box>
    );
  }
}

const ChatOutlineButton = (props: ChatOutlineButtonProps) => {
  const { index, prompt, reply, pitch, showLabel, active } = props;
  return (
    <Tooltip
      closeDelay={0}
      positioning={{ placement: "right" }}
      content={
        <Stack gap="2xs" maxW="xs">
          <Text lineClamp={2}>{prompt}</Text>
          {reply && <Text lineClamp={3}>{reply}</Text>}
        </Stack>
      }
    >
      <chakra.button
        type="button"
        data-outline-entry={index}
        aria-label={prompt}
        aria-current={active ? "location" : undefined}
        style={{ height: pitch }}
      >
        <Box as="span" data-outline-mark="" aria-hidden="true" />
        {showLabel && (
          <Box as="span" data-outline-label="">
            {prompt}
          </Box>
        )}
      </chakra.button>
    </Tooltip>
  );
};
