import { expect, test } from "bun:test";
import { createRuntimeCandidateInspection } from "./runtime-candidate-inspection";

const fixture = () => {
  const inspected: string[] = [];
  const inspection = createRuntimeCandidateInspection({
    acceptedId: async () => null,
    isEligible: async (path) => {
      inspected.push(path);
      return false;
    },
    onError: (error) => {
      throw error;
    },
  });
  return { inspected, inspection };
};

test("unchanged attachments wait for maintenance and never hold up real edits", async () => {
  const { inspected, inspection } = fixture();
  try {
    await inspection.inspect("one", true);
    await inspection.inspect("one", true);
    await inspection.inspect("two", true);
    expect(inspected).toEqual([]);
    await inspection.inspect("two");
    expect(inspected).toEqual(["two"]);
    await inspection.resume();
    expect(inspected).toEqual(["two", "one"]);
    await inspection.inspect("three", true);
    expect(inspected).toEqual(["two", "one", "three"]);
  } finally {
    await inspection.dispose();
  }
});

test("cancel and dispose drop unstarted candidate work", async () => {
  const { inspected, inspection } = fixture();
  await inspection.inspect("one", true);
  inspection.cancel("one");
  await inspection.resume();
  expect(inspected).toEqual([]);
  await inspection.dispose();
  const second = fixture();
  await second.inspection.inspect("two", true);
  await second.inspection.dispose();
  await second.inspection.resume();
  expect(second.inspected).toEqual([]);
});
