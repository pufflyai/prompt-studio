import { expect, test } from "bun:test";
import { boardState, followCamera, followSession, presenterView, screenPoint } from "./board-state";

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
