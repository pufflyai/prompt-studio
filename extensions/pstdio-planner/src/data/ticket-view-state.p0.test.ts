import { expect, test } from "bun:test";
import { milestoneStates } from "./milestone-progress";
import { plannerStorage } from "./planner-storage.fixture";

test("a project without milestones does not scan tickets to compute unused milestone progress", async () => {
  const storage = plannerStorage();
  const prepare = storage.records.readModels.prepare.bind(storage.records.readModels);
  let preparations = 0;
  storage.records.readModels.prepare = (input, options) => {
    preparations++;
    return prepare(input, options);
  };
  expect(await milestoneStates(storage, {}, { done: true }, "2026-01-01")).toEqual({});
  expect(preparations).toBe(0);
});
