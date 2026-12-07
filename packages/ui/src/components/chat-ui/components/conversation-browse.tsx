import { type PointerEvent, useState } from "react";
import { Portal } from "@/utils/ui-scope";
import "./chat-navigation.css";

export interface ConversationBrowseItem {
  /** Turn id used to scroll the log to this user message. */
  id: string;
  /** The user message this tick indexes (shown in the hover card). */
  message: string;
  /** Optional assistant reply preview; hidden for a turn not yet answered. */
  reply?: string;
}

interface ConversationBrowseProps {
  items: ConversationBrowseItem[];
  onSelect?: (id: string) => void;
  /** Overlay the log's left edge with a scrim instead of reserving a gutter (panels under ~480px). */
  floating?: boolean;
}

// The rail is a lens, not a chart: tick length encodes distance from the pointer, never content.
const MIN_USER_MESSAGES = 3;
const TICK_MIN_WIDTH = 10;
const TICK_MAX_WIDTH = 26;
const LENS_RADIUS = 4;

interface BrowseCardPosition {
  left: number;
  top: number;
}

// Raised-cosine falloff over LENS_RADIUS neighbours: 1 at the pointer, 0 at the edge of the lens.
const lensFactor = (index: number, pointerIndex: number | null) => {
  if (pointerIndex === null) return 0;
  const distance = Math.abs(index - pointerIndex);
  if (distance >= LENS_RADIUS) return 0;
  return (1 + Math.cos((Math.PI * distance) / LENS_RADIUS)) / 2;
};

const tickTone = (index: number, pointerIndex: number | null) => {
  if (pointerIndex === null) return undefined;
  const distance = Math.abs(index - pointerIndex);
  if (distance < 0.5) return "active";
  if (distance < LENS_RADIUS) return "near";
  return undefined;
};

const ConversationBrowseCard = (props: { item: ConversationBrowseItem; position: BrowseCardPosition }) => {
  const { item, position } = props;

  return (
    <Portal>
      <div className="pstdio-chat-browse-card" style={{ left: position.left, top: position.top }}>
        <p className="pstdio-chat-navigation-preview">{item.message}</p>
        {item.reply ? (
          <p className="pstdio-chat-navigation-preview" data-secondary>
            {item.reply}
          </p>
        ) : null}
      </div>
    </Portal>
  );
};

/**
 * ChatBrowse — the conversation scrubber for the chat log's left gutter. One tick per user
 * message, in order; the ticks nearest the pointer swell into a lens (growing along X only, so
 * the row you aim at never moves), and the active tick raises a preview card. Clicking a tick
 * selects that turn. Hidden below a few messages, where a gutter costs space and buys nothing.
 */
export const ConversationBrowse = (props: ConversationBrowseProps) => {
  const { items, onSelect, floating = false } = props;
  const [pointerIndex, setPointerIndex] = useState<number | null>(null);
  const [cardPosition, setCardPosition] = useState<BrowseCardPosition | null>(null);

  if (items.length < MIN_USER_MESSAGES) return null;

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / rect.height;
    const next = Math.min(items.length - 1, Math.max(0, fraction * items.length - 0.5));
    const nextActiveIndex = Math.round(next);
    setPointerIndex(next);
    setCardPosition({
      left: rect.right,
      top: rect.top + ((nextActiveIndex + 0.5) / items.length) * rect.height,
    });
  };

  const activeIndex = pointerIndex === null ? null : Math.round(pointerIndex);
  const activeItem = activeIndex === null ? null : items[activeIndex];

  return (
    <div className="pstdio-chat-browse">
      <div
        className="pstdio-chat-browse-rail"
        data-floating={floating || undefined}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setPointerIndex(null)}
      >
        {items.map((item, index) => (
          <button
            type="button"
            key={item.id}
            className="pstdio-chat-browse-tick"
            data-tone={tickTone(index, pointerIndex)}
            style={{ width: TICK_MIN_WIDTH + (TICK_MAX_WIDTH - TICK_MIN_WIDTH) * lensFactor(index, pointerIndex) }}
            aria-label={`Jump to message ${index + 1}`}
            onClick={() => onSelect?.(item.id)}
          />
        ))}
      </div>
      {activeItem && cardPosition ? <ConversationBrowseCard item={activeItem} position={cardPosition} /> : null}
    </div>
  );
};
