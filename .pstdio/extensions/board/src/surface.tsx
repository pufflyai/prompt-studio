import { Box, Text } from "@chakra-ui/react";
import { Canvas, LiveBoard, type LiveBoardAdapter, zoomCanvas } from "@pstdio/ui/canvas";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { type Action, type Change, draw, type Kind, movement, position, type Shape } from "./model";
import { Options, ShapeView } from "./shape";
import { Tools } from "./tools";

interface Props {
  items: Shape[];
  active: boolean;
  status: string;
  open?: Parameters<typeof LiveBoard>[0]["open"];
  change: (edit: Change) => void;
}
interface Gesture {
  item: Shape;
  pointer: number;
  x: number;
  y: number;
  zoom: number;
  action: Action;
}
const moved = (start: Gesture, event: PointerEvent) =>
  position(start.item, event.clientX - start.x, event.clientY - start.y, start.zoom, start.action);

export function Surface(props: Props) {
  const { items, open, active, status, change } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const [camera, move] = useState({ x: 0, y: 0, zoom: 1 });
  const [selected, select] = useState<string | undefined>("start");
  const [editing, edit] = useState(false);
  const [hand, pan] = useState(false);
  const [draft, preview] = useState<Shape>();
  const gesture = useRef<Gesture | undefined>(undefined);
  const current = useRef({ items, selected, draft, camera });
  current.current = { items, selected, draft, camera };
  const listeners = useRef(new Set<() => void>());
  const [board] = useState<LiveBoardAdapter>(() => ({
    read() {
      const { camera, draft, selected } = current.current;
      return {
        camera,
        selected,
        drag: gesture.current?.action === "move" ? draft : undefined,
        width: viewport.current?.clientWidth ?? 0,
        height: viewport.current?.clientHeight ?? 0,
      };
    },
    bounds(id) {
      const { draft, items } = current.current;
      if (draft?.id === id) return draft;
      return items.find((item) => item.id === id);
    },
    subscribe(listener) {
      listeners.current.add(listener);
      return () => listeners.current.delete(listener);
    },
    previewCamera(next) {
      current.current.camera = next;
      move(next);
    },
    cancelDrag() {
      gesture.current = undefined;
      preview(undefined);
    },
  }));
  useEffect(() => {
    const notify = () => {
      for (const listener of listeners.current) listener();
    };
    const observer = new ResizeObserver(notify);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    for (const listener of listeners.current) listener();
  });
  useEffect(() => {
    const start = gesture.current;
    if (!active || (start && !items.some((item) => item.id === start.item.id))) board.cancelDrag();
    if (selected && !items.some((item) => item.id === selected)) {
      select(undefined);
      edit(false);
    }
  }, [active, board, items, selected]);
  const focus = items.find((item) => item.id === selected);
  function apply(item: Shape | null) {
    if (!item && !focus) return;
    change({ id: item?.id ?? focus!.id, shape: item });
    select(item?.id);
  }
  function duplicate() {
    if (focus) apply({ ...focus, id: crypto.randomUUID(), x: focus.x + 30, y: focus.y + 30 });
  }
  function add(kind: Kind) {
    if (!viewport.current) return;
    pan(false);
    const x = (viewport.current.clientWidth / 2 - camera.x) / camera.zoom;
    const y = (viewport.current.clientHeight / 2 - camera.y) / camera.zoom;
    const offset = (items.length % 5) * 20;
    const shape = draw(kind, { x: x + offset, y: y + offset });
    apply(shape);
    edit(kind === "Text");
  }
  function begin(e: PointerEvent, item: Shape, action: Action) {
    if (e.button !== 0 || gesture.current || hand) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    select(item.id);
    gesture.current = { pointer: e.pointerId, item, x: e.clientX, y: e.clientY, zoom: camera.zoom, action };
  }
  const cancel = (e: PointerEvent) => {
    if (gesture.current?.pointer === e.pointerId) board.cancelDrag();
  };
  const finish = (e: PointerEvent) => {
    const start = gesture.current;
    if (start?.pointer !== e.pointerId) return;
    board.cancelDrag();
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 2) change(movement(moved(start, e), start.action));
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!active || editing || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
        return;
      if (event.key === "Escape") {
        if (!gesture.current) select(undefined);
        board.cancelDrag();
      }
      if (!focus || gesture.current) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        change({ id: focus.id, shape: null });
        select(undefined);
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [active, editing, focus, change, board]);
  // A smaller follower may need to fit a wider area than local zoom controls allow.
  const minZoom = Math.min(0.25, camera.zoom);
  return (
    <Canvas
      ref={viewport}
      aria-label="Board"
      position="relative"
      width="full"
      height="100vh"
      minZoom={minZoom}
      maxZoom={4}
      zoom={camera.zoom}
      onZoom={(delta) => {
        board.cancelDrag();
        move(zoomCanvas(camera, delta, { minZoom, maxZoom: 4 }));
      }}
      onPan={(delta) => {
        board.cancelDrag();
        move({ ...camera, x: camera.x + delta.x, y: camera.y + delta.y });
      }}
      onReset={() => {
        board.cancelDrag();
        move({ x: 0, y: 0, zoom: 1 });
      }}
      onClick={(e) => {
        if (
          e.target instanceof Element &&
          e.currentTarget.contains(e.target) &&
          !e.target.closest("[data-canvas-control]")
        )
          select(undefined);
      }}
      onPointerMove={(e) => {
        const start = gesture.current;
        if (start?.pointer === e.pointerId) preview(moved(start, e));
      }}
      onPointerUp={finish}
      onPointerCancel={cancel}
    >
      <Box
        position="absolute"
        inset="0"
        pointerEvents="none"
        transformOrigin="0 0"
        onLostPointerCapture={cancel}
        style={{ transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})` }}
      >
        {items.map((item) => (
          <ShapeView
            key={item.id}
            item={
              draft?.id === item.id
                ? { ...item, x: draft.x, y: draft.y, width: draft.width, height: draft.height }
                : item
            }
            selected={item.id === selected && !hand}
            editing={editing && item.id === selected}
            hand={hand}
            begin={begin}
            edit={(enabled) => {
              if (enabled) select(item.id);
              edit(enabled);
            }}
            save={change}
          />
        ))}
      </Box>
      {focus && !hand && !draft && !editing && (
        <Options
          item={focus}
          left={camera.x + (focus.x + focus.width / 2) * camera.zoom}
          top={camera.y + focus.y * camera.zoom}
          save={change}
          remove={() => apply(null)}
          duplicate={duplicate}
          edit={() => edit(true)}
        />
      )}
      <Text
        role="status"
        position="absolute"
        right="4"
        top="4"
        textStyle="body-sm"
        color="fg.muted"
        pointerEvents="none"
      >
        {status}
      </Text>
      <Tools add={add} hand={hand} pan={pan} />
      {open && <LiveBoard active={active} viewport={viewport} board={board} open={open} />}
    </Canvas>
  );
}
