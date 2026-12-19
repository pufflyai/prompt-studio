import { expect, test } from "bun:test";
import { createPreviewFetch } from "./preview-fetch";

test("preview requests queue in order, skip cancellations and release capacity on failure", async () => {
  const started: string[] = [];
  const first = Promise.withResolvers<Response>();
  const send = createPreviewFetch(async (input) => {
    started.push(String(input));
    if (input === "first") return first.promise;
    return new Response("ok");
  });
  const active = Array.from({ length: 5 }, () => send("first"));
  const signal = new AbortController();
  const aborted = send("aborted", { signal: signal.signal });
  const next = send("next");
  const last = send("last");
  expect(started).toHaveLength(5);
  signal.abort();
  await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
  first.reject(new Error("network down"));
  await Promise.allSettled(active);
  expect((await next).ok).toBe(true);
  expect((await last).ok).toBe(true);
  expect(started.slice(5)).toEqual(["next", "last"]);
});

test("the browser receives keepalive requests before unload even when preview requests are queued", async () => {
  const block = Promise.withResolvers<Response>();
  const started: string[] = [];
  const send = createPreviewFetch(async (input) => {
    started.push(input instanceof Request ? input.url : String(input));
    return block.promise;
  });
  const active = Array.from({ length: 5 }, () => send("loading"));
  const request = new Request("https://example.test/cleanup", { keepalive: true });
  // Bun ignores the Request constructor keepalive option. Model the browser property.
  Object.defineProperty(request, "keepalive", { value: true });
  const pending = [
    send("regular"),
    send(request, { keepalive: false }),
    send("move", { keepalive: true }),
    send(request),
  ];
  expect(started.slice(5)).toEqual(["move", request.url]);
  block.resolve(new Response());
  await Promise.all([...active, ...pending]);
  expect(started.slice(7)).toEqual(["regular", request.url]);
});
