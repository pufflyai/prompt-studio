/** @jsxImportSource @emotion/react */
import { bindDrag } from "@ui-sdk/core";
import { createMenuController, Menu, MenuContent, MenuItem } from "@ui-sdk/react/menu";
import { MessageCircle } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";

const alignments = ["left", "center", "right"] as const;
export type Alignment = (typeof alignments)[number];
type Point = { x: number; y: number };
type Preview = { surface: "bubble" | "panel"; point: Point; target?: Alignment };
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
export const useFloatingPlacement = () => {
  const panel = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLButtonElement>(null);
  const cleanup = useRef<() => void>(null);
  const [alignment, setAlignment] = useState<Alignment>("right");
  const [origin, setOrigin] = useState<Point>();
  const free = origin !== undefined;
  const [preview, setPreview] = useState<Preview>();
  const [menu] = useState(() => createMenuController());
  useEffect(() => () => cleanup.current?.(), []);
  const align = (next: Alignment) => {
    setAlignment(next);
    setOrigin(undefined);
  };
  const moveFreely = (point?: Point) => {
    const node = panel.current;
    setOrigin(point ?? (node && { x: node.offsetLeft, y: node.offsetTop }) ?? undefined);
  };
  const drag = (event: PointerEvent<HTMLElement>, node: HTMLElement, surface: Preview["surface"]) => {
    const parent = node.offsetParent;
    if (event.button !== 0 || !event.isPrimary || !(parent instanceof HTMLElement)) return;
    if (surface === "panel") event.preventDefault();
    const area = parent.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const start = { x: box.left - area.left, y: box.top - area.top };
    const { clientX, clientY } = event;
    const snap = surface === "bubble" || !free;
    const placement = (x: number, y: number): Preview => ({
      surface,
      point: {
        x: clamp(start.x + x - clientX, parent.clientWidth - node.offsetWidth),
        y: snap ? start.y : clamp(start.y + y - clientY, parent.clientHeight - node.offsetHeight),
      },
      target: snap ? alignments[clamp(Math.floor((3 * (x - area.left)) / area.width), 2)] : undefined,
    });
    cleanup.current?.();
    cleanup.current = bindDrag(node, event.nativeEvent, {
      threshold: 5,
      cancelOnEscape: true,
      onMove: ({ x, y }) => setPreview(placement(x, y)),
      onEnd: (end, canceled) => {
        if (!canceled && (Math.abs(end.clientX - clientX) >= 5 || Math.abs(end.clientY - clientY) >= 5)) {
          const next = placement(end.clientX, end.clientY);
          if (next.target) setAlignment(next.target);
          else setOrigin(next.point);
        }
        setPreview(undefined);
        cleanup.current = null;
      },
    });
  };
  const keyboard = (event: KeyboardEvent<HTMLElement>, bubble = false) => {
    if (!event.altKey || !event.shiftKey || !event.key.startsWith("Arrow")) return;
    const delta = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const node = panel.current;
    const parent = node?.offsetParent;
    if (free && !bubble && node && parent instanceof HTMLElement)
      setOrigin({
        x: clamp(node.offsetLeft + delta[0] * 16, parent.clientWidth - node.offsetWidth),
        y: clamp(node.offsetTop + delta[1] * 16, parent.clientHeight - node.offsetHeight),
      });
    else setAlignment(alignments[clamp(alignments.indexOf(alignment) + delta[0], 2)]);
  };
  return {
    panel,
    bubble,
    menu,
    alignment,
    align,
    origin,
    moveFreely,
    drag,
    preview,
    keyboard,
  };
};

type Placement = ReturnType<typeof useFloatingPlacement>;
export const FloatingPlacementActions = ({
  placement,
  floating,
  bubble,
  actions,
  onFloat,
  onAttach,
}: {
  placement: Placement;
  floating: boolean;
  bubble: boolean;
  actions: { label: string; run: () => void }[];
  onFloat?: () => void;
  onAttach?: () => void;
}) => (
  <Menu controller={placement.menu}>
    <MenuContent>
      {actions.map(({ label, run }) => (
        <MenuItem key={label} value={label} onSelect={run}>
          {label}
        </MenuItem>
      ))}
      {onFloat && !bubble && (
        <MenuItem value="presentation" disabled={floating && !onAttach} onSelect={floating ? onAttach : onFloat}>
          {floating ? "Reattach Side panel" : "Float Side panel"}
        </MenuItem>
      )}
      {(floating || bubble) &&
        alignments.map((edge) => (
          <MenuItem key={edge} value={edge} onSelect={() => placement.align(edge)}>
            Align {edge}
          </MenuItem>
        ))}
      {floating && (
        <>
          <MenuItem value="snap" onSelect={() => placement.align(placement.alignment)}>
            Snap to alignment
          </MenuItem>
          <MenuItem value="free" onSelect={() => placement.moveFreely()}>
            Move freely
          </MenuItem>
        </>
      )}
    </MenuContent>
  </Menu>
);

export const SidePanelBubble = ({
  placement,
  onOpen,
  onMenu,
  label,
}: {
  placement: Placement;
  onOpen: () => void;
  onMenu: () => void;
  label: string;
}) => {
  const left = placement.preview?.surface === "bubble" ? placement.preview.point.x : undefined;
  return (
    <button
      type="button"
      aria-label={`Open ${label}`}
      aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight Shift+F10"
      title={`Open ${label}`}
      ref={placement.bubble}
      data-side-panel-bubble=""
      data-alignment={placement.alignment}
      css={bubbleStyle}
      style={left === undefined ? undefined : { left, right: "auto", transform: "none" }}
      onPointerDown={(event) => placement.drag(event, event.currentTarget, "bubble")}
      onClick={onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu();
        void placement.menu.open({ anchor: event.currentTarget, event: event.nativeEvent, focus: "first" });
      }}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault();
          onMenu();
          void placement.menu.open({ anchor: event.currentTarget, event: event.nativeEvent, focus: "first" });
        } else placement.keyboard(event, true);
      }}
    >
      <MessageCircle size={20} aria-hidden="true" />
    </button>
  );
};

export const SnapIndicators = ({ preview }: { preview: Preview | undefined }) =>
  !preview?.target ? null : (
    <div aria-hidden="true" data-snap-surface={preview.surface} css={snapStyle}>
      {alignments.map((edge) => (
        <span key={edge} data-selected={preview.target === edge || undefined} />
      ))}
    </div>
  );
const bubbleStyle = {
  position: "absolute",
  bottom: 24,
  right: 24,
  zIndex: 5,
  width: 48,
  height: 48,
  borderRadius: "50%",
  display: "grid",
  placeItems: "center",
  background: "var(--ui-primary)",
  color: "var(--ui-primary-foreground)",
  boxShadow: "var(--ui-shadow)",
  border: "1px solid var(--ui-border)",
  "&:is(:hover, :focus-visible, :active)": { borderColor: "var(--ui-ring)" },
  cursor: "grab",
  touchAction: "none",
  "&[data-alignment=left]": { left: 24, right: "auto" },
  "&[data-alignment=center]": { left: "50%", right: "auto", transform: "translateX(-50%)" },
} as const;
const snapStyle = {
  position: "absolute",
  zIndex: 6,
  pointerEvents: "none",
  insetInline: 8,
  bottom: 8,
  display: "flex",
  justifyContent: "space-between",
  "& span": {
    width: 48,
    height: 6,
    borderRadius: 999,
    background: "color-mix(in srgb, var(--pstdio-drop-muted) 40%, transparent)",
  },
  "&[data-snap-surface=bubble]": { insetInline: 45, bottom: 45, "& span": { width: 6 } },
  "& span[data-selected]": { background: "var(--pstdio-drop)" },
} as const;
