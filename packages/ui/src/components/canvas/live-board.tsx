import { Box, Button, Text } from "@chakra-ui/react";
import type { ResourceLiveResult, ResourceLiveUpdate } from "@pstdio/sdk/extensions";
import { type RefObject, useEffect, useRef, useState } from "react";
import {
  type BoardEvents,
  type BoardState,
  boardState,
  followCamera,
  type LiveBoardAdapter,
  screenPoint,
} from "./board-state";
import type { CanvasCamera, CanvasPoint } from "./canvas.types";
import { ResourceParticipants } from "./resource-participants";

type Update = ResourceLiveUpdate<BoardState, BoardEvents>;
type People = Extract<Update, { kind: "snapshot" }>["people"];
interface LiveBoardProps {
  viewport: RefObject<HTMLElement | null>;
  board: LiveBoardAdapter;
  open(onUpdate: (update: Update) => void): {
    state(value: BoardState | null): Promise<ResourceLiveResult>;
    event(name: "highlight", value: { id: string }): Promise<ResourceLiveResult>;
    close(): void;
  };
}
type Highlight = { id: string; name: string };

const Marks = ({
  people,
  pointers,
  board,
  highlight,
}: {
  pointers: boolean;
  people: People;
  board: LiveBoardAdapter;
  highlight?: Highlight;
}) => {
  const { camera } = board.read();
  const outline = (id: string, label: string, position?: CanvasPoint, flash = false) => {
    const bounds = board.bounds(id);
    if (!bounds) return null;
    const { x, y } = position ?? bounds;
    const point = screenPoint(camera, x, y);
    return (
      <Box
        position="absolute"
        left={`${point.x}px`}
        top={`${point.y}px`}
        width={`${bounds.width * camera.zoom}px`}
        height={`${bounds.height * camera.zoom}px`}
        borderWidth={flash ? "4px" : "2px"}
        data-drag-preview={position ? id : undefined}
        borderStyle={position ? "dashed" : "solid"}
        borderColor={flash ? "fg.warning" : "border.accent"}
        borderRadius="sm"
      >
        <Text textStyle="paragraph/XS/regular" bg="bg.inverted" color="fg.inverted" px="xs" width="fit-content">
          {label}
        </Text>
      </Box>
    );
  };
  return (
    <Box position="absolute" inset="0" pointerEvents="none" overflow="hidden" zIndex="2">
      {people.flatMap((person) =>
        person.views.map(({ viewId, state }) => {
          if (!state) return null;
          const point = state.x !== null && state.y !== null ? screenPoint(camera, state.x, state.y) : undefined;
          return (
            <Box key={viewId}>
              {state.dragging && state.left !== null && state.top !== null
                ? outline(state.dragging, person.displayName, { x: state.left, y: state.top })
                : state.selected && outline(state.selected, person.displayName)}
              {pointers && point && (
                <Text
                  position="absolute"
                  left={`${point.x}px`}
                  top={`${point.y}px`}
                  whiteSpace="nowrap"
                  bg="bg.inverted"
                  color="fg.inverted"
                  px="xs"
                  borderRadius="sm"
                  textStyle="paragraph/XS/regular"
                >
                  ↖ {person.displayName}
                </Text>
              )}
            </Box>
          );
        }),
      )}
      {highlight && outline(highlight.id, `${highlight.name} highlighted`, undefined, true)}
    </Box>
  );
};

const sameCamera = (a: CanvasCamera, b: CanvasCamera) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;
const useFollow = (board: LiveBoardAdapter, people: People) => {
  const [following, follow] = useState<string>();
  const [previous, remember] = useState<CanvasCamera>();
  const restore = useRef<CanvasCamera | undefined>(undefined);
  useEffect(
    () => () => {
      if (restore.current) board.previewCamera(restore.current);
    },
    [board],
  );
  const target = people.flatMap((p) => p.views).find((v) => v.viewId === following)?.state;
  useEffect(() => {
    if (!following) return;
    let applied: CanvasCamera | undefined;
    const stop = () => follow(undefined);
    const apply = () => {
      const local = board.read();
      if (applied && !sameCamera(applied, local.camera)) {
        restore.current = undefined;
        return stop();
      }
      const camera = target && followCamera(target, local.width, local.height);
      if (!camera) return stop();
      if (sameCamera(camera, local.camera)) {
        applied = local.camera;
        return;
      }
      board.previewCamera(camera);
      applied = board.read().camera;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    apply();
    const unsubscribe = board.subscribe(apply);
    const off = board.onFrameInput?.((input) => {
      if (input === "escape") stop();
    });
    window.addEventListener("keydown", key, true);
    return () => {
      off?.();
      unsubscribe();
      window.removeEventListener("keydown", key, true);
    };
  }, [following, target, board]);
  return {
    following,
    onFollow: (id?: string) => {
      if (id && !following) {
        restore.current = board.read().camera;
        remember(restore.current);
      }
      follow(id);
    },
    canReturn: !!previous,
    onReturn: () => {
      if (previous) board.previewCamera(previous);
      restore.current = undefined;
      remember(undefined);
    },
  };
};

export const LiveBoard = ({ board, open, viewport }: LiveBoardProps) => {
  const [visible, show] = useState(false);
  const [available, connected] = useState(false);
  const [people, roster] = useState<People>([]);
  const [highlight, pulse] = useState<Highlight>();
  const [pointers, display] = useState(true);
  const [broadcast, broadcastPointer] = useState(true);
  const [sharing, share] = useState(false);
  const [revision, redraw] = useState(0);
  const [notice, announce] = useState("");
  const live = useRef<ReturnType<typeof open> | undefined>(undefined);
  const follow = useFollow(board, people);
  useEffect(() => {
    if (!visible) return;
    let online = false;
    const session = open((update) => {
      if (update.kind === "ready") {
        online = true;
        connected(true);
        announce("");
      }
      if (update.kind === "snapshot") roster(update.people);
      if (update.kind === "event") pulse({ id: update.value.id, name: update.sender.displayName });
      if (update.kind === "unavailable") {
        connected(false);
        roster([]);
        pulse(undefined);
        share(false);
        if (online) board.cancelDrag();
        online = false;
      }
    });
    live.current = session;
    return () => {
      live.current = undefined;
      session.close();
      connected(false);
      roster([]);
      pulse(undefined);
      share(false);
    };
  }, [board, open, visible]);
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => pulse(undefined), 1600);
    return () => clearTimeout(timer);
  }, [highlight]);
  useEffect(() => {
    const element = viewport.current;
    if (!available || !element) return;
    let pointer: CanvasPoint | undefined;
    let frame = 0;
    let sent = "";
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const publish = async (value: BoardState, next: string) => {
      const mine = ++attempt;
      clearTimeout(retry);
      sent = next;
      const session = live.current;
      if (!session) return;
      const result = await session.state(value);
      if (mine !== attempt || result === "sent") return;
      // Refused state must not leave the previous pointer or drag alive in the host.
      if (result === "invalid" && (await session.state(null)) === "sent") return;
      if (mine !== attempt) return;
      sent = "";
      retry = setTimeout(schedule, 350);
    };
    const update = () => {
      frame = 0;
      const value = boardState(board.read(), broadcast ? pointer : undefined, sharing && !follow.following);
      const next = JSON.stringify(value);
      if (next !== sent) void publish(value, next);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const move = (e: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      pointer = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
      schedule();
    };
    const clear = () => {
      pointer = undefined;
      schedule();
    };
    const frameInput = board.onFrameInput?.((input) => {
      if (input === "escape") return;
      pointer = input === "leave" ? undefined : input;
      schedule();
    });
    const off = board.subscribe(() => {
      redraw((v) => v + 1);
      schedule();
    });
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", clear);
    element.addEventListener("pointercancel", clear);
    schedule();
    return () => {
      attempt++;
      clearTimeout(retry);
      frameInput?.();
      off();
      cancelAnimationFrame(frame);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", clear);
      element.removeEventListener("pointercancel", clear);
    };
  }, [available, board, broadcast, follow.following, sharing, viewport]);
  const selected = board.read().selected;
  const point = async () => {
    if (!selected) return;
    const result = await live.current?.event("highlight", { id: selected });
    announce(result === "sent" ? "Highlight sent" : "Highlight unavailable");
  };
  return (
    <>
      <Marks board={board} people={people} pointers={pointers} highlight={highlight} />
      <Box
        position="absolute"
        top="sm"
        left="sm"
        maxW="90%"
        bg="bg"
        borderRadius="md"
        zIndex="3"
        data-board-revision={revision}
      >
        <ResourceParticipants
          visible={visible}
          available={available}
          onVisibility={show}
          people={people.map((p) => ({ ...p, presenting: p.views.find((v) => v.state?.width)?.viewId }))}
          {...follow}
          onFollow={(id) => {
            share(false);
            follow.onFollow(id);
          }}
        >
          <Button size="xs" variant="ghost" disabled={!!follow.following} onClick={() => share(!sharing)}>
            {sharing ? "Stop sharing view" : "Share my view"}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => display(!pointers)}>
            {pointers ? "Hide remote pointers" : "Show remote pointers"}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => broadcastPointer(!broadcast)}>
            {broadcast ? "Hide my pointer" : "Share my pointer"}
          </Button>
          <Button size="xs" variant="ghost" disabled={!selected} onClick={point}>
            Highlight selection
          </Button>
          <Text role="status">{notice}</Text>
        </ResourceParticipants>
      </Box>
    </>
  );
};
