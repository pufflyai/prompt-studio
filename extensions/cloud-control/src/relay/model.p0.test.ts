import { expect, test } from "bun:test";
import { relayChartState } from "./model";

const state = (id: string, values: (number | null)[], error?: string) =>
  relayChartState({ id, points: values.map((value, time) => ({ value, time, series: "Observed" })), error });

test("idle relay messages distinguish request latency from failure counts", () => {
  for (const values of [[], [null], [null, null]]) {
    expect(state("latency", values)).toBe("noRequests");
    expect(state("errors", values)).toBe("noFailures");
    expect(state("cpu", values)).toBe("noObservations");
  }
  expect(state("errors", [0, null, 0])).toBe("noFailures");
  expect(state("errors", [0, 1])).toBe("chart");
  expect(state("latency", [0])).toBe("chart");
  expect(state("cpu", [0])).toBe("chart");
  expect(state("errors", [], "Offline")).toBe("error");
  expect(state("latency", [null], "Offline")).toBe("error");
});
