import { expect, test } from "bun:test";
import { boardState, followCamera, screenPoint } from "./board-state";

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
