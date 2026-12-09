import { expect, test } from "bun:test";
import { batchWorkbenchChanges, notifyWorkbenchChange, notifyWorkbenchEffect } from "./workbench-batch";

test("owned effects wait for transitive store notifications and yield to notifications they create", () => {
  const events: string[] = [];
  batchWorkbenchChanges(() => {
    notifyWorkbenchEffect({}, () => {
      events.push("first effect");
      notifyWorkbenchChange({}, () => events.push("effect notification"));
    });
    notifyWorkbenchEffect({}, () => events.push("second effect"));
    notifyWorkbenchChange({}, () => {
      events.push("first notification");
      notifyWorkbenchChange({}, () => events.push("second notification"));
    });
  });
  expect(events).toEqual([
    "first notification",
    "second notification",
    "first effect",
    "effect notification",
    "second effect",
  ]);
});

test("repeated notifications retain one effect per owner and unbatched requests still finish synchronously", () => {
  const owner = {};
  const events: string[] = [];
  batchWorkbenchChanges(() => {
    notifyWorkbenchEffect(owner, () => events.push("owned effect"));
    notifyWorkbenchEffect(owner, () => events.push("duplicate effect"));
    expect(events).toEqual([]);
  });
  expect(events).toEqual(["owned effect"]);
  notifyWorkbenchEffect({}, () => events.push("outside effect"));
  expect(events).toEqual(["owned effect", "outside effect"]);
});
