import { expect, test } from "bun:test";
import { passedNeighbors } from "./panel-carry";

test("a carried panel passes each neighbor halfway across it", () => {
  const steps = [400, 200];
  expect(passedNeighbors(steps, 200, 0)).toBe(0);
  expect(passedNeighbors(steps, 201, 0)).toBe(1);
  expect(passedNeighbors(steps, 500, 1)).toBe(1);
  expect(passedNeighbors(steps, 501, 1)).toBe(2);
});

test("a passed neighbor stays put until the panel clearly returns", () => {
  expect(passedNeighbors([400], 180, 1)).toBe(1);
  expect(passedNeighbors([400], 130, 1)).toBe(0);
});
