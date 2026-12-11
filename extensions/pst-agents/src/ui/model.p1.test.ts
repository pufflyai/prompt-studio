import { expect, test } from "bun:test";
import { createLoader, createTaskSender, mergePage } from "./model";

test("task retries preserve exact bytes and request identity after refusal or transport failure; Off never submits", async () => {
  const inputs: { key: string; prompt: string }[] = [];
  let mode = "offline";
  const send = createTaskSender(async (input) => {
    inputs.push(input);
    if (mode === "offline") throw new Error("offline");
    return mode === "accepted" ? { requestId: "accepted" } : {};
  });
  const prompt = " \tKeep CRLF\r\n ";
  await expect(send(prompt, false)).rejects.toThrow("Turn the agent On");
  expect(inputs).toHaveLength(0);
  await expect(send(prompt, true)).rejects.toThrow("offline");
  mode = "refused";
  await send(prompt, true);
  mode = "accepted";
  await send(prompt, true);
  expect(inputs.map((input) => input.prompt)).toEqual([prompt, prompt, prompt]);
  expect(new Set(inputs.map((input) => input.key)).size).toBe(1);
  await send(prompt, true);
  expect(inputs[3]?.key).not.toBe(inputs[0]?.key);
});

test("repeated Send while awaiting a receipt cannot create a second submission", async () => {
  const accepted = Promise.withResolvers<{ requestId: string }>();
  let calls = 0;
  const send = createTaskSender(() => {
    calls++;
    return accepted.promise;
  });
  const first = send("first", true);
  await send("changed draft", true);
  expect(calls).toBe(1);
  accepted.resolve({ requestId: "accepted" });
  expect(await first).toEqual({ requestId: "accepted" });
});

test("first-page refresh retains older loaded history, deduplicates stable IDs and replaces changed status", () => {
  const loaded = [
    { id: "current", status: "running" },
    { id: "older", status: "completed" },
  ];
  const merged = mergePage(
    [
      { id: "new", status: "accepted" },
      { id: "current", status: "completed" },
    ],
    loaded,
  );
  expect(merged).toEqual([
    { id: "new", status: "accepted" },
    { id: "current", status: "completed" },
    { id: "older", status: "completed" },
  ]);
  expect(
    mergePage(merged, [
      { id: "older", status: "completed" },
      { id: "oldest", status: "failed" },
    ]).map(({ id }) => id),
  ).toEqual(["new", "current", "older", "oldest"]);
});

const pending = <T>() => Promise.withResolvers<T>();
test("subscription precedes initial read and a newer event response wins over an older read", async () => {
  const first = pending<number>();
  const second = pending<number>();
  let subscribed = false;
  let refresh = () => {};
  let reads = 0;
  const loader = createLoader(
    () => {
      expect(subscribed).toBe(true);
      return reads++ ? second.promise : first.promise;
    },
    (listener) => {
      subscribed = true;
      refresh = listener;
      return () => {
        subscribed = false;
      };
    },
  );
  const stop = loader.start();
  refresh();
  second.resolve(2);
  await second.promise;
  await Promise.resolve();
  expect(loader.get().data).toBe(2);
  first.resolve(1);
  await first.promise;
  await Promise.resolve();
  expect(loader.get().data).toBe(2);
  stop();
  expect(subscribed).toBe(false);
});

test("a disposed resource never publishes an old response into its replacement", async () => {
  const read = pending<string>();
  const loader = createLoader(
    () => read.promise,
    () => () => {},
  );
  let notifications = 0;
  loader.subscribe(() => notifications++);
  const stop = loader.start();
  stop();
  read.resolve("old agent");
  await read.promise;
  await Promise.resolve();
  expect(loader.get().data).toBeUndefined();
  expect(notifications).toBe(1);
});

test("an unsuccessful refresh keeps the last visible data and exposes its error", async () => {
  let fail = false;
  const loader = createLoader(
    async () => {
      if (fail) throw new Error("offline");
      return "saved";
    },
    () => () => {},
  );
  const stop = loader.start();
  await loader.refresh();
  fail = true;
  await loader.refresh();
  expect(loader.get()).toMatchObject({ data: "saved", error: "Error: offline", loading: false });
  stop();
});
