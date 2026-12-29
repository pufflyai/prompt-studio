import { expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { LinkedResource } from "../activity-resources";
import {
  besideActivity,
  createRefresher,
  createResourceReader,
  refreshQueries,
  resourcesByThread,
} from "./use-linked-resources";

const resource = (id: string): LinkedResource => ({
  id,
  type: "ticket",
  label: id,
  target: { kind: "page", page: { kind: "page", id: "ticket" } },
});

test("threads read their links in batches, and a failed batch fails only its own sessions", async () => {
  const calls: string[][] = [];
  const read = createResourceReader(async (ids) => {
    calls.push(ids);
    if (ids.includes("12")) throw new Error("Unavailable");
    return ids.map((sessionId) => ({ sessionId, resources: [resource(sessionId)] }));
  });
  const results = await Promise.allSettled(Array.from({ length: 14 }, (_, index) => read(String(index))));
  expect(calls.map((ids) => ids.length)).toEqual([12, 2]);
  expect(results.map(({ status }) => status)).toEqual([
    ...Array.from({ length: 12 }, () => "fulfilled" as const),
    "rejected",
    "rejected",
  ]);
  await read("0");
  expect(calls).toHaveLength(3);
});

test("a session that could not be read fails alone, so its last links stay", async () => {
  const read = createResourceReader(async (ids) =>
    ids.map((sessionId) => ({ sessionId, resources: sessionId === "bad" ? null : [resource(sessionId)] })),
  );
  const [good, bad] = await Promise.allSettled([read("good"), read("bad")]);
  expect([good.status, bad.status]).toEqual(["fulfilled", "rejected"]);
});

test("a thread with several sessions shows each resource once", () => {
  const threads = resourcesByThread(
    [
      { threadId: "a", sessionId: "1" },
      { threadId: "a", sessionId: "2" },
      { threadId: "b", sessionId: "3" },
    ],
    new Map([
      ["1", [resource("x")]],
      ["2", [resource("x"), resource("y")]],
      ["3", undefined],
    ]),
  );
  expect(threads.get("a")?.map(({ id }) => id)).toEqual(["x", "y"]);
  expect(threads.get("b")).toEqual([]);
});

test("a page opens beside Activity and a web address opens as it is", () => {
  expect(besideActivity(resource("x").target)).toMatchObject({ region: "side", open: "preview" });
  const web = { kind: "href" as const, href: "https://example.com" };
  expect(besideActivity(web)).toEqual(web);
});

test("changes during a refresh share one more refresh, and a failure does not stop later ones", async () => {
  const passes: { resolve(): void; reject(error: Error): void }[] = [];
  const refresh = createRefresher(() => {
    const pass = Promise.withResolvers<void>();
    passes.push(pass);
    return pass.promise;
  }, 0);
  const done = refresh();
  for (let index = 0; index < 20; index++) void refresh();
  expect(passes).toHaveLength(1);
  passes[0].reject(new Error("Unavailable"));
  while (passes.length < 2) await Bun.sleep(1);
  passes[1].resolve();
  await done;
  expect(passes).toHaveLength(2);
  void refresh();
  expect(passes).toHaveLength(3);
  passes[2].resolve();
});

test("a link added during the first read still appears", async () => {
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const first = Promise.withResolvers<string>();
  let reads = 0;
  const stop = new QueryObserver(queries, {
    queryKey: ["s1"],
    queryFn: () => (reads++ ? "new" : first.promise),
  }).subscribe(() => undefined);
  const refreshed = refreshQueries(queries);
  first.resolve("old");
  await refreshed;
  expect(queries.getQueryData<string>(["s1"])).toBe("new");
  await refreshQueries(queries);
  expect(reads).toBe(3);
  stop();
  queries.clear();
});
