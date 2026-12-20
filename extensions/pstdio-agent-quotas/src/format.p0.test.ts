import { expect, test } from "bun:test";
import { formatProjection, quotaBar } from "./format";

const now = Date.parse("2026-12-20T12:00:00Z");
const limit = {
  id: "session",
  label: "Session",
  windowMinutes: 300,
  resetsAt: new Date(now + 150 * 60000).toISOString(),
};

test.each([
  [75, 25, false],
  [50, 50, false],
  [45, 45, true],
  [0, 0, true],
  [100, 0, false],
] as const)("the forecast stripe stays inside the %i%% remaining bar", (remainingPercent, stripedPercent, overflow) => {
  expect(quotaBar({ ...limit, remainingPercent }, now, now)).toMatchObject({ stripedPercent, overflow });
});

test("an unknown reset leaves the full remaining allowance solid", () => {
  expect(quotaBar({ id: "model", label: "Model", remainingPercent: 43 }, now, now)).toMatchObject({
    stripedPercent: 0,
    overflow: false,
  });
});

test("a marginal overflow stays distinguishable from using exactly the allowance", () => {
  expect(formatProjection(100)).toBe("100");
  expect(formatProjection(100.334)).toBe(">100");
  expect(formatProjection(100.6)).toBe("101");
});
