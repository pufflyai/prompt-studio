import "@pstdio/ui/style.css";
import { Button, Text } from "@chakra-ui/react";
import { createWebviewClient, defineExtensionView, type GuestHost, openResourceLive } from "@pstdio/sdk/extensions";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import {
  type BoardEvents,
  type BoardState,
  Canvas,
  type CanvasPoint,
  LiveBoard,
  type LiveBoardAdapter,
  zoomCanvas,
} from "@pstdio/ui/canvas";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "../extension";

const size = { width: 160, height: 80 };
const Board = ({ host }: { host: GuestHost }) => {
  const visible = useWebviewVisibility();
  const viewport = useRef<HTMLDivElement>(null);
  const client = useMemo(() => createWebviewClient<typeof commands>(host), [host]);
  const [saved, accept] = useState<CanvasPoint>();
  const [draft, preview] = useState<CanvasPoint>();
  const [pending, hold] = useState<CanvasPoint>();
  const writes = useRef(Promise.resolve());
  const observed = useRef(0);
  const [notice, announce] = useState("");
  const [camera, move] = useState({ x: 0, y: 0, zoom: 1 });
  const gesture = useRef<(CanvasPoint & { zoom: number; pointerId: number }) | undefined>(undefined);
  const point = draft ?? pending ?? saved;
  const current = useRef({ point, draft, camera });
  current.current = { point, draft, camera };
  const listeners = useRef(new Set<() => void>());
  const board = useMemo<LiveBoardAdapter>(
    () => ({
      read() {
        const { camera, draft } = current.current;
        return {
          camera,
          selected: "card",
          width: viewport.current?.clientWidth ?? 0,
          height: viewport.current?.clientHeight ?? 0,
          drag: draft && { id: "card", ...draft },
        };
      },
      bounds(id) {
        const point = current.current.point;
        return id === "card" && point ? { ...point, ...size } : undefined;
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
    }),
    [],
  );
  useEffect(() => {
    if (!visible) {
      board.cancelDrag();
      return;
    }
    let active = true;
    let retry: ReturnType<typeof setTimeout>;
    let stream: ReturnType<typeof client.streams.watch> | undefined;
    const consume = async () => {
      stream = client.streams.watch();
      for await (const card of stream)
        if (active) {
          observed.current++;
          accept(card);
          announce((value) => (value === "Reconnecting to saved card" ? "" : value));
        }
      return (await stream.outcome).ok;
    };
    const connect = () => {
      void consume()
        .catch(() => false)
        .then((ok) => {
          if (!active) return;
          if (!ok) announce("Reconnecting to saved card");
          retry = setTimeout(connect, 2500);
        });
    };
    connect();
    return () => {
      active = false;
      clearTimeout(retry);
      void stream?.cancel();
    };
  }, [client, visible, board]);
  useEffect(() => {
    const changed = () => {
      for (const listener of listeners.current) listener();
    };
    const observer = new ResizeObserver(changed);
    if (viewport.current) observer.observe(viewport.current);
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") board.cancelDrag();
    };
    window.addEventListener("keydown", cancel);
    return () => {
      observer.disconnect();
      window.removeEventListener("keydown", cancel);
    };
  }, [board]);
  useEffect(() => {
    for (const listener of listeners.current) listener();
  });
  const open = useCallback<Parameters<typeof LiveBoard>[0]["open"]>(
    (onUpdate) => openResourceLive<BoardState, BoardEvents>(host, { visible: true, onUpdate }),
    [host],
  );
  // End the live preview on release, but keep the card at the drop point while
  // storage commits. A slower earlier save must not undo the next drag.
  const drop = (position: CanvasPoint) => {
    board.cancelDrag();
    hold(position);
    announce("Saving");
    const write = writes.current.then(async () => {
      const before = observed.current;
      await client.commands.save(position);
      // A newer synchronized position may already have arrived before the acknowledgement.
      if (observed.current === before) accept(position);
    });
    writes.current = write
      .then(
        () => {
          if (writes.current === completion) announce("Saved");
        },
        () => {
          if (writes.current === completion) announce("Save refused");
        },
      )
      .finally(() => hold((value) => (value === position ? undefined : value)));
    const completion = writes.current;
  };
  const cancel = (event: { pointerId: number }) => {
    if (gesture.current?.pointerId === event.pointerId) board.cancelDrag();
  };
  // A smaller follower may need to fit a wider area than local zoom controls allow.
  const minZoom = Math.min(0.25, camera.zoom);
  return (
    <Canvas
      ref={viewport}
      position="relative"
      width="100%"
      height="100vh"
      zoom={camera.zoom}
      minZoom={minZoom}
      maxZoom={4}
      onZoom={(change) => {
        board.cancelDrag();
        move(zoomCanvas(camera, change, { minZoom, maxZoom: 4 }));
      }}
      onPan={(delta) => {
        board.cancelDrag();
        move({ ...camera, x: camera.x + delta.x, y: camera.y + delta.y });
      }}
    >
      {point && (
        <Button
          data-canvas-control
          position="absolute"
          left={`${camera.x + point.x * camera.zoom}px`}
          top={`${camera.y + point.y * camera.zoom}px`}
          width={`${size.width}px`}
          height={`${size.height}px`}
          transformOrigin="top left"
          transform={`scale(${camera.zoom})`}
          touchAction="none"
          transition="none"
          onPointerDown={(e) => {
            if (e.button !== 0 || gesture.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            gesture.current = {
              pointerId: e.pointerId,
              zoom: camera.zoom,
              x: e.clientX - point.x * camera.zoom,
              y: e.clientY - point.y * camera.zoom,
            };
          }}
          onPointerMove={(e) => {
            const start = gesture.current;
            if (start?.pointerId === e.pointerId)
              preview({ x: (e.clientX - start.x) / start.zoom, y: (e.clientY - start.y) / start.zoom });
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onPointerUp={(event) => {
            const start = gesture.current;
            if (start?.pointerId !== event.pointerId || !draft) return;
            drop({ x: (event.clientX - start.x) / start.zoom, y: (event.clientY - start.y) / start.zoom });
          }}
        >
          Review card
        </Button>
      )}
      <LiveBoard active={visible} viewport={viewport} board={board} open={open} />
      <Text position="absolute" bottom="sm" left="sm" role="status">
        {notice}
      </Text>
    </Canvas>
  );
};
export default defineExtensionView({
  render({ mount, host }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <Board host={host} />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
