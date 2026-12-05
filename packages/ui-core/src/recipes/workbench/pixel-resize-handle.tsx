/** @jsxImportSource @emotion/react */
import { bindDrag } from "@ui-sdk/core";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { separator } from "./styles";

interface PixelResizeProps {
  dockId: string;
  label: string;
  horizontal: boolean;
  before: boolean;
  size: number;
  minimum: number;
  maximum?: number;
  visible: boolean;
  collapsible: boolean;
  disabled: boolean;
  hidden?: boolean;
  children: ReactNode;
  onSizeChange: (size: number) => void;
  onVisibleChange: (visible: boolean) => void;
}

// Project preferences and accessibility expose the named dock's physical size.
export const PixelResizeHandle = (props: PixelResizeProps) => {
  const { horizontal, before, minimum, maximum, visible } = props;
  const element = useRef<HTMLDivElement>(null);
  const cleanup = useRef<() => void>(null);
  const [available, setAvailable] = useState(maximum ?? props.size);
  const [draft, setDraft] = useState<number>();
  const dimension = horizontal ? "width" : "height";
  const max = Math.min(available, maximum ?? available);
  const min = Math.min(minimum, max);
  const clamp = (size: number) => Math.round(Math.max(min, Math.min(max, size)));
  const size = draft ?? (visible ? clamp(props.size) : 0);
  useLayoutEffect(() => {
    const handle = element.current;
    const group = handle?.parentElement;
    if (!group || !handle) return;
    const measure = () => {
      const room = group.getBoundingClientRect()[dimension] - handle.getBoundingClientRect()[dimension];
      setAvailable(Math.max(0, Math.floor(room) - (horizontal ? 320 : 240)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    observer.observe(handle);
    return () => observer.disconnect();
  }, [dimension, horizontal]);
  useLayoutEffect(() => {
    const group = element.current?.parentElement;
    group?.style.setProperty("--workbench-dock-size", `${size}px`);
    return () => {
      group?.style.removeProperty("--workbench-dock-size");
    };
  }, [size]);
  useLayoutEffect(() => () => cleanup.current?.(), []);
  const commit = (next: number) => {
    if (next > 0) props.onSizeChange(next);
    if (next > 0 !== visible) props.onVisibleChange(next > 0);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (props.disabled || !event.isPrimary || event.button !== 0) return;
    const coordinate = horizontal ? "clientX" : "clientY";
    const start = event[coordinate];
    const threshold = horizontal ? Math.max(72, Math.min(160, min / 2)) : 72;
    const nextSize = (point: number) => {
      const raw = size + (point - start) * (before ? 1 : -1);
      return props.collapsible && raw <= threshold ? 0 : clamp(raw);
    };
    cleanup.current = bindDrag(event.currentTarget, event.nativeEvent, {
      cancelOnEscape: true,
      onMove: ({ x, y }) => setDraft(nextSize(horizontal ? x : y)),
      onEnd: (end, canceled) => {
        cleanup.current = null;
        setDraft(undefined);
        if (!canceled && end[coordinate] !== start) commit(nextSize(end[coordinate]));
      },
    });
  };
  const decrease = horizontal ? "ArrowLeft" : "ArrowUp";
  const increase = horizontal ? "ArrowRight" : "ArrowDown";
  const inward = before ? increase : decrease;
  const outward = before ? decrease : increase;
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (props.disabled) return;
    if (!visible) {
      if (event.key !== "End" && event.key !== inward) return;
      props.onVisibleChange(true);
    } else {
      const sizes: Record<string, number> = {
        Home: props.collapsible ? 0 : min,
        End: max,
        [inward]: clamp(size + 24),
        [outward]: clamp(size - 24),
      };
      const next = sizes[event.key];
      if (next === undefined) return;
      commit(next);
    }
    event.preventDefault();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: An adjustable window splitter needs a focusable separator.
    <div
      ref={element}
      role="separator"
      tabIndex={props.disabled ? -1 : 0}
      aria-disabled={props.disabled || undefined}
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-label={props.label}
      aria-controls={props.dockId}
      aria-valuemin={props.collapsible ? 0 : min}
      aria-valuemax={max}
      aria-valuenow={size}
      aria-valuetext={`${size} px`}
      data-orientation={horizontal ? "horizontal" : "vertical"}
      data-position={before ? "before" : "after"}
      data-closed={!visible || undefined}
      data-dragging={draft !== undefined || undefined}
      css={separator}
      style={{
        display: props.hidden ? "none" : undefined,
        flex: "none",
        touchAction: "none",
        cursor: horizontal ? "col-resize" : "row-resize",
      }}
      onPointerDown={drag}
      onKeyDown={keyboard}
      onDoubleClick={() => {
        if (!props.disabled && (props.collapsible || !visible)) props.onVisibleChange(!visible);
      }}
    >
      {props.children}
    </div>
  );
};
