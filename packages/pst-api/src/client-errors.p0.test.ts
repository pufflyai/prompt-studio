import { expect, test } from "bun:test";
import { clientErrorLimiter } from "./client-errors";

test("repeated reports and overflow share one drop count per connection per minute", () => {
  const counts: number[] = [];
  const timers: (() => void)[] = [];
  const accept = clientErrorLimiter(
    (n) => counts.push(n),
    (fn) => {
      timers.push(fn);
    },
  );
  expect(accept("a", "same")).toBe(true);
  expect(accept("b", "same")).toBe(true);
  expect(accept("a", "same")).toBe(false);
  for (let i = 0; i < 30; i++) accept("a", String(i));
  expect(timers.length).toBe(2);
  expect(counts).toEqual([]);
  timers[0]!();
  expect(counts).toEqual([2]);
});
