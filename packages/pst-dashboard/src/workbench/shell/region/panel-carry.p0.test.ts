import { expect, test } from "bun:test";
import { passedNeighbors } from "./panel-carry";

test("a carried panel passes a neighbor after a short drag, however large the neighbor is", () => {
  const steps = [1200, 400];
  expect(passedNeighbors(steps, 80, 0)).toBe(0);
  expect(passedNeighbors(steps, 81, 0)).toBe(1);
  expect(passedNeighbors(steps, 1280, 1)).toBe(1);
  expect(passedNeighbors(steps, 1281, 1)).toBe(2);
});

test("a carried panel passes a small neighbor halfway across it", () => {
  expect(passedNeighbors([56], 28, 0)).toBe(0);
  expect(passedNeighbors([56], 29, 0)).toBe(1);
});

test("a passed neighbor stays put until the panel clearly returns", () => {
  expect(passedNeighbors([400], 60, 1)).toBe(1);
  expect(passedNeighbors([400], 50, 1)).toBe(0);
});
