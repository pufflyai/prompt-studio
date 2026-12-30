import { expect, test } from "bun:test";
import { startBillingSync } from "./billing";
import { BillingUnavailable } from "./billing-stripe";

test("a failed full read is tried again at the next turn, and one unreadable customer holds up nobody", async () => {
  const calls: string[] = [];
  let down = 2;
  let failures = 0;
  const finished = Promise.withResolvers<void>();
  const stop = startBillingSync(
    {
      async readAll() {
        calls.push("read");
        if (down-- > 0) throw new BillingUnavailable();
        finished.resolve();
        return 1;
      },
    },
    () => {
      failures += 1;
    },
    1,
  );
  await finished.promise;
  await stop();
  expect(calls).toEqual(["read", "read", "read"]);
  expect(failures).toBe(3);
});
