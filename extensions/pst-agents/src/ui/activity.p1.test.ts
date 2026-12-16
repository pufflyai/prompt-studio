import { expect, test } from "bun:test";
import { createTaskSender, groupThreads } from "./model";
import { activityStatus } from "./status";

test("interleaved turns stay together in reading order, with the most recent conversation last", () => {
  const root = { id: "a", threadId: "a" },
    other = { id: "b", threadId: "b" },
    reply = { id: "c", threadId: "a" };
  expect(groupThreads([root, other, reply])).toEqual([[other], [root, reply]]);
  expect(groupThreads([reply])).toEqual([[reply]]);
});
test("active requests identify the agent that is typing", () => {
  const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
    fallback?.replace("{{name}}", String(args?.name)) ?? "";
  expect(activityStatus("running", t, "Reviewer")).toBe("Reviewer is typing");
  expect(activityStatus("in_progress", t, "Supervisor")).toBe("Supervisor is typing");
  expect(activityStatus("queued", t, "Reviewer")).toBe("Queued");
});

test("switching threads preserves the original request key after a lost response", async () => {
  const keys: string[] = [];
  const send = createTaskSender(async (input) => {
    keys.push(input.key);
    if (keys.length === 1) throw new Error("Offline");
    return { requestId: "ok" };
  });
  await expect(send("Check this", true, "one")).rejects.toThrow("Offline");
  await send("Check this", true, "two");
  await send("Check this", true, "one");
  expect(keys[1]).not.toBe(keys[0]);
  expect(keys[2]).toBe(keys[0]);
});

test("rapid replies get distinct keys and receipts without waiting for Activity refresh", async () => {
  const keys: string[] = [];
  const receipt = Promise.withResolvers<void>();
  const refresh = Promise.withResolvers<void>();
  let refreshing = false;
  const send = createTaskSender(
    async ({ key }) => {
      keys.push(key);
      await receipt.promise;
      return { requestId: key };
    },
    () => {
      refreshing = true;
      return refresh.promise;
    },
  );
  const first = send("Continue", true, "thread");
  const next = send("Continue", true, "thread");
  receipt.resolve();
  expect((await first)?.requestId).toBe(keys[0]);
  expect(refreshing).toBe(true);
  expect((await next)?.requestId).toBe(keys[1]);
  expect(new Set(keys).size).toBe(2);
  refresh.resolve();
});

test("overlapping lost replies retain separate retry keys for their attachments", async () => {
  const keys: string[] = [];
  const send = createTaskSender(async ({ key }) => {
    keys.push(key);
    if (keys.length <= 2) throw new Error("offline");
    return { requestId: key };
  });
  const reply = (fileId: string) => send("Look", true, "thread", [{ fileId, name: "file" }]);
  await Promise.allSettled([reply("a"), reply("b")]);
  await reply("a");
  await reply("b");
  expect(keys.slice(2)).toEqual(keys.slice(0, 2));
});

test("sending a replacement draft retires the earlier lost reply key", async () => {
  const keys: string[] = [];
  const send = createTaskSender(async ({ key }) => {
    keys.push(key);
    if (keys.length === 1) throw new Error("offline");
    return { requestId: key };
  });
  await expect(send("A", true, "thread")).rejects.toThrow();
  await send("B", true, "thread");
  await send("A", true, "thread");
  expect(new Set(keys).size).toBe(3);
});

test("identical overlapping failures can each recover their original receipt", async () => {
  const keys: string[] = [];
  const send = createTaskSender(async ({ key }) => {
    keys.push(key);
    if (keys.length <= 2) throw new Error("offline");
    return { requestId: key };
  });
  const reply = () => send("same", true, "thread");
  await Promise.allSettled([reply(), reply()]);
  await reply();
  await reply();
  expect(keys.slice(2)).toEqual(keys.slice(0, 2));
});

test("recovering a replacement draft retires the superseded lost receipt", async () => {
  const keys: string[] = [];
  const send = createTaskSender(async ({ key }) => {
    keys.push(key);
    if (keys.length <= 2) throw new Error("offline");
    return { requestId: key };
  });
  await expect(send("A", true, "thread")).rejects.toThrow();
  await expect(send("B", true, "thread")).rejects.toThrow();
  await send("B", true, "thread");
  await send("A", true, "thread");
  expect(keys[2]).toBe(keys[1]);
  expect(keys[3]).not.toBe(keys[0]);
});

test("a rejected replacement preserves the unconfirmed reply's retry key", async () => {
  const keys: string[] = [];
  const send = createTaskSender(async ({ key, prompt }) => {
    keys.push(key);
    if (prompt === "B") throw new Error("Unconfirmed earlier reply");
    return keys.length === 1 ? { status: "uncertain" } : { requestId: key };
  });
  await send("A", true, "thread");
  await expect(send("B", true, "thread")).rejects.toThrow();
  expect((await send("A", true, "thread"))?.requestId).toBe(keys[0]);
});
