import { expect, test } from "bun:test";
import { observeTyping } from "./activity-typing";

test("typing hides local echoes, clears only the stopped thread and expires a lost stop", async () => {
  let names: Map<string | null, string[]> = new Map();
  const controller = new AbortController();
  const receive = observeTyping(
    "sam",
    controller.signal,
    (next) => {
      names = next;
    },
    25,
  );
  const signal = { participantId: "jordan", name: "Jordan", active: true, thread: "root" };
  receive({ ...signal, participantId: "sam" });
  expect(names.size).toBe(0);
  receive(signal);
  receive(signal);
  receive({ ...signal, thread: null });
  expect(names.get("root")).toEqual(["Jordan"]);
  receive({ ...signal, active: false });
  expect(names.has("root")).toBe(false);
  expect(names.get(null)).toEqual(["Jordan"]);
  await Bun.sleep(50);
  expect(names.size).toBe(0);
  controller.abort();
});
