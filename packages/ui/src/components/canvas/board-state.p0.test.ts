import { expect, test } from "bun:test";
import { retarget, sample } from "./board-motion";
import {
  boardState,
  followCamera,
  followSession,
  interpolateBoard,
  pointerPosition,
  presenceSummary,
  presenterView,
  screenPoint,
} from "./board-state";

test("the pointer stays in world coordinates and the shared center fits a different viewport", () => {
  const camera = { x: -40, y: 20, zoom: 2 };
  const state = boardState({ camera, selected: "card", width: 800, height: 400 }, { x: 160, y: 120 }, true);
  expect([state.x, state.y]).toEqual([100, 50]);
  const follower = followCamera(state, 300, 300)!;
  expect(screenPoint(follower, 220, 90)).toEqual({ x: 150, y: 150 });
  expect(screenPoint(follower, state.x!, state.y!)).toEqual({ x: 60, y: 120 });
  expect(followCamera({ ...state, width: 0 }, 300, 300)).toBeUndefined();
  expect(followCamera(boardState({ camera, width: 800, height: 400 }, undefined, false), 300, 300)).toBeUndefined();
});

test("a fresh snapshot cannot steal a local pan before the next paint or hide the followed view", () => {
  const state = boardState({ camera: { x: 50, y: 10, zoom: 2 }, width: 640, height: 480 }, undefined, true);
  let camera = { x: 0, y: 0, zoom: 1 };
  const adapter = {
    read: () => ({ camera, width: 320, height: 240 }),
    previewCamera: (next: typeof camera) => {
      camera = next;
    },
    subscribe: () => () => {},
    bounds: () => undefined,
    cancelDrag: () => {},
  };
  const update = followSession();
  expect(update(adapter, state)).toBe("following");
  camera = { ...camera };
  expect(update(adapter, { ...state })).toBe("following");
  camera = { ...camera, x: 80 };
  expect(update(adapter, { ...state, centerX: 25 })).toBe("navigated");
  expect(camera.x).toBe(80);
  expect(
    presenterView(
      [
        { viewId: "new", state },
        { viewId: "original", state },
      ],
      "original",
    ),
  ).toBe("original");
});

test("remote motion advances between samples and clears immediately when a gesture ends", () => {
  const local = { camera: { x: 0, y: 0, zoom: 1 }, width: 800, height: 600, selected: "card" };
  const sample = (x: number) =>
    boardState({ ...local, camera: { ...local.camera, x }, drag: { id: "card", x, y: x } }, { x: 2 * x, y: x }, true);
  const a = sample(0),
    b = sample(100);
  const middle = interpolateBoard(a, b, 0.5);
  expect(middle).toMatchObject({ x: 50, y: 50, left: 50, top: 50, centerX: 350 });
  expect(interpolateBoard(a, b, 1)).toEqual(b);
  expect(interpolateBoard(b, boardState(local, undefined, false), 0.2)).toEqual(boardState(local, undefined, false));
  expect(interpolateBoard(a, { ...b, dragging: "other" }, 0.5).left).toBe(100);
});

test("one person with another view counts once and edge pointers remain visible at different zoom levels", () => {
  expect(presenceSummary([{ self: true, viewCount: 2 }, { viewCount: 1 }])).toEqual({ count: 2, views: 4 });
  expect(presenceSummary([{ viewCount: 1 }])).toEqual({ count: 2, views: 2 });
  expect(pointerPosition({ x: 880, y: 180 }, 480, 340)).toMatchObject({ x: 480, y: 180, direction: "→" });
  expect(pointerPosition({ x: 80, y: 50 }, 480, 340)).toMatchObject({ x: 80, y: 50, direction: "" });
});

test("bunched relay updates keep moving through the next long gap and settle after idle", () => {
  const local = { camera: { x: 0, y: 0, zoom: 1 }, width: 800, height: 600 };
  let tracks: ReturnType<typeof retarget> = new Map();
  const receive = (now: number) => {
    const state = boardState({ ...local, drag: { id: "card", x: now, y: 0 } }, { x: now, y: 0 }, true);
    tracks = retarget(
      [{ personId: "member", displayName: "Alex", views: [{ viewId: "v", deviceId: "d", state }] }],
      tracks,
      now,
    );
    return tracks.get("v")!;
  };
  receive(0);
  receive(170);
  const burst = receive(200);
  expect(sample(burst, 350).x!).toBeGreaterThan(sample(burst, 300).x!);
  expect(sample(burst, 350).left).toBeLessThan(200);
  expect(sample(burst, 400).left).toBe(200);
  expect(sample(receive(5000), 5200).x).toBe(5000);
});

test("several bunched snapshots do not collapse motion to a single frame between relay ticks", () => {
  let tracks: ReturnType<typeof retarget> = new Map();
  for (const now of [0, 130, 140, 150, 160]) {
    const state = boardState(
      { camera: { x: 0, y: 0, zoom: 1 }, width: 800, height: 600, drag: { id: "card", x: now, y: 0 } },
      { x: now, y: 0 },
      true,
    );
    tracks = retarget(
      [{ personId: "member", displayName: "Alex", views: [{ viewId: "v", deviceId: "d", state }] }],
      tracks,
      now,
    );
  }
  const motion = tracks.get("v")!;
  expect(sample(motion, 260).left!).toBeGreaterThan(sample(motion, 230).left!);
  expect(sample(motion, 260).x).toBeLessThan(160);
  expect(sample(motion, 400).x).toBe(160);
});

test("playback passes through a corner instead of restarting toward the newest packet", () => {
  let tracks: ReturnType<typeof retarget> = new Map();
  const local = { camera: { x: 0, y: 0, zoom: 1 }, width: 800, height: 600 };
  for (const [time, x, y] of [
    [0, 0, 0],
    [32, 32, 0],
    [64, 32, 32],
  ] as const) {
    const state = boardState(local, { x, y }, false);
    tracks = retarget(
      [{ personId: "p", displayName: "Kim", views: [{ viewId: "v", deviceId: "d", state }] }],
      tracks,
      time,
    );
  }
  const route = tracks.get("v")!;
  const path = Array.from({ length: 80 }, (_, i) => sample(route, 64 + i));
  expect(path.some((p) => p.x === 32 && p.y === 0)).toBe(true);
  expect(path.every((p) => p.x === 32 || p.y === 0)).toBe(true);
  expect(path.at(-1)).toMatchObject({ x: 32, y: 32 });
  const hidden = boardState(local, undefined, false);
  const cleared = retarget(
    [{ personId: "p", displayName: "Kim", views: [{ viewId: "v", deviceId: "d", state: hidden }] }],
    tracks,
    70,
  );
  expect(sample(cleared.get("v")!, 70).x).toBeNull();
});
