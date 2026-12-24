import { expect, test } from "bun:test";
import { extensionInstallConcurrency } from "./extension-install-concurrency";
import { prepareCheckoutSources } from "./extension-source-checkout";

test("starter checkout overlaps independent names within the installation limit and keeps request order", async () => {
  const names = Array.from({ length: extensionInstallConcurrency + 2 }, (_, i) => `test.tool-${i}`);
  const signal = new AbortController().signal;
  const started: string[] = [];
  const gate = Promise.withResolvers<void>();
  const result = prepareCheckoutSources(
    [...names, names[0]!],
    async (name, _dir, ref, owner) => {
      expect(owner).toBe(signal);
      started.push(name);
      await gate.promise;
      return { path: name, ref: ref! };
    },
    "checkout",
    signal,
  );
  const first = started.slice();
  gate.resolve();
  const sources = await result;
  expect(first).toEqual(names.slice(0, extensionInstallConcurrency));
  expect(started).toEqual(names);
  expect(Object.keys(sources)).toEqual(names);
  expect(sources[names.at(-1)!]).toEqual({ path: names.at(-1)!, ref: "checkout" });
});

test("a failed checkout drains sibling writes before the worker removes their shared stage", async () => {
  let drained = false;
  await expect(
    prepareCheckoutSources(
      ["test.failed", "test.sibling"],
      async (name) => {
        if (name === "test.failed") throw new Error("failed preparation");
        await Bun.sleep(1);
        drained = true;
        return { path: name, ref: "test" };
      },
      undefined,
      new AbortController().signal,
    ),
  ).rejects.toThrow("failed preparation");
  expect(drained).toBe(true);
});

test("cancellation prevents queued names from preparing or handing off a checkout", async () => {
  const controller = new AbortController();
  const names = Array.from({ length: extensionInstallConcurrency + 2 }, (_, i) => `test.tool-${i}`);
  let count = 0;
  await expect(
    prepareCheckoutSources(
      names,
      async (name) => {
        count++;
        controller.abort(new Error("stopped"));
        return { path: name, ref: "test" };
      },
      undefined,
      controller.signal,
    ),
  ).rejects.toThrow("stopped");
  expect(count).toBe(1);
});
