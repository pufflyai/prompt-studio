import { Box, Button, Text } from "@chakra-ui/react";
import type { ResourceLiveResult, ResourceLiveUpdate } from "@pstdio/sdk/extensions";
import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { type Highlight, Marks } from "./board-marks";
import { type People, useBoardMotion } from "./board-motion";
import {
  type BoardEvents,
  type BoardState,
  boardState,
  followSession,
  type LiveBoardAdapter,
  presenterView,
} from "./board-state";
import type { CanvasCamera, CanvasPoint } from "./canvas.types";
import { ResourceParticipants } from "./resource-participants";

type Update = ResourceLiveUpdate<BoardState, BoardEvents>;

interface LiveBoardProps {
  initialPresence?: { visible: boolean; pointer: boolean };
  onPresenceChange?(value: { visible: boolean; pointer: boolean }): void;
  /** Suspend a hidden panel without losing its explicit join choice. */
  active?: boolean;
  viewport: RefObject<HTMLElement | null>;
  board: LiveBoardAdapter;
  open(onUpdate: (update: Update) => void): {
    state(value: BoardState | null): Promise<ResourceLiveResult>;
    event(name: "highlight", value: { id: string }): Promise<ResourceLiveResult>;
    close(): void;
  };
}
const useFollow = (board: LiveBoardAdapter, people: People, viewport: LiveBoardProps["viewport"]) => {
  const [following, follow] = useState<string>();
  const [previous, remember] = useState<CanvasCamera>();
  const update = useRef(followSession());
  const applied = useRef<CanvasCamera | undefined>(undefined);
  const restore = useRef<CanvasCamera | undefined>(undefined);
  useEffect(
    () => () => {
      const last = applied.current;
      const camera = board.read().camera;
      if (restore.current && last && camera.x === last.x && camera.y === last.y && camera.zoom === last.zoom)
        board.previewCamera(restore.current);
    },
    [board],
  );
  const target = people.flatMap((p) => p.views).find((v) => v.viewId === following)?.state;
  const current = useRef(target);
  const apply = useEffectEvent((state: typeof target) => {
    const status = update.current(board, state);
    if (status === "following") applied.current = board.read().camera;
    if (status === "navigated") restore.current = undefined;
    if (status !== "following") follow(undefined);
  });
  useLayoutEffect(() => {
    current.current = target;
    if (!following) return;
    apply(target);
  }, [following, target]);
  useEffect(() => {
    if (!following) return;
    const stop = () => follow(undefined);

    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    const element = viewport.current;
    const manipulate = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-board-revision]")) return;
      stop();
    };
    element?.addEventListener("pointerdown", manipulate, true);
    const unsubscribe = board.subscribe(() => apply(current.current));
    const off = board.onFrameInput?.((input) => {
      if (input === "escape") stop();
    });
    window.addEventListener("keydown", key, true);
    return () => {
      element?.removeEventListener("pointerdown", manipulate, true);
      off?.();
      unsubscribe();
      window.removeEventListener("keydown", key, true);
    };
  }, [following, board, viewport]);
  return {
    following,
    onFollow: (id?: string) => {
      if (id && !following) {
        update.current = followSession();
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

export const LiveBoard = (props: LiveBoardProps) => {
  const { board, open, viewport, active = true } = props;
  const [join, setJoin] = useState(props.initialPresence?.visible ? 1 : 0);
  const cursor = useRef<CanvasPoint | undefined>(undefined);
  const [available, connected] = useState(false);
  const [people, roster] = useState<People>([]);
  const [highlight, pulse] = useState<Highlight>();
  const [pointers, display] = useState(true);
  const [broadcast, broadcastPointer] = useState(props.initialPresence?.pointer ?? true);
  const [sharing, share] = useState(false);
  const [revision, redraw] = useState(0);
  const [notice, announce] = useState("");
  const live = useRef<ReturnType<typeof open> | undefined>(undefined);
  const displayed = useBoardMotion(people);
  const follow = useFollow(board, displayed, viewport);
  useEffect(() => {
    if (!join || !active) return;
    announce("");
    let online = false;
    let retired = false;
    const session = open((update) => {
      if (retired) return;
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
      retired = true;
      live.current = undefined;
      session.close();
      connected(false);
      roster([]);
      pulse(undefined);
      share(false);
    };
  }, [board, open, join, active]);
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => pulse(undefined), 1600);
    return () => clearTimeout(timer);
  }, [highlight]);
  useEffect(() => {
    const element = viewport.current;
    if (!available || !element) return;
    if (!broadcast) cursor.current = undefined;
    let frame = 0;
    let last = 0;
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
    const update = (time: number) => {
      frame = 0;
      if (time - last < 30) return schedule();
      last = time;
      const value = boardState(board.read(), broadcast ? cursor.current : undefined, sharing && !follow.following);
      const next = JSON.stringify(value);
      if (next !== sent) void publish(value, next);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const move = (e: PointerEvent) => {
      if (!broadcast || (e.target instanceof Element && e.target.closest("[data-board-revision]"))) return;
      const bounds = element.getBoundingClientRect();
      cursor.current = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
      schedule();
    };
    const clear = () => {
      cursor.current = undefined;
      schedule();
    };
    const frameInput = board.onFrameInput?.((input) => {
      if (!broadcast || input === "escape" || input === "leave") return;
      cursor.current = input;
      schedule();
    });
    const off = board.subscribe(() => {
      redraw((v) => v + 1);
      schedule();
    });
    element.addEventListener("pointermove", move);
    // A user crossing into the people menu or another window is still present.
    element.addEventListener("pointercancel", clear);
    schedule();
    return () => {
      attempt++;
      clearTimeout(retry);
      frameInput?.();
      off();
      cancelAnimationFrame(frame);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointercancel", clear);
    };
  }, [available, board, broadcast, follow.following, sharing, viewport]);
  if (!active) return null;
  const selected = board.read().selected;
  const point = async () => {
    if (!selected) return;
    const result = await live.current?.event("highlight", { id: selected });
    announce(result === "sent" ? "Highlight sent" : "Highlight unavailable");
  };
  return (
    <>
      <Marks board={board} people={displayed} pointers={pointers} highlight={highlight} />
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
          visible={join > 0}
          available={available}
          onVisibility={(next) => {
            if (!next) {
              cursor.current = undefined;
              announce("");
            }
            props.onPresenceChange?.({ visible: next, pointer: broadcast });
            setJoin(next ? 1 : 0);
          }}
          onRetry={() => setJoin((g) => g + 1)}
          people={people.map((p) => ({
            ...p,
            viewCount: p.views.length,
            presenting: presenterView(p.views, follow.following),
          }))}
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
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              props.onPresenceChange?.({ visible: join > 0, pointer: !broadcast });
              broadcastPointer(!broadcast);
            }}
          >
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
