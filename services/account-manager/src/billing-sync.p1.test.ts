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
        return 1;
      },
      async sendSeats() {
        calls.push("seats");
        if (calls.length === 5) finished.resolve();
      },
    },
    () => {
      failures += 1;
    },
    1,
  );
  await finished.promise;
  await stop();
  expect(calls.slice(0, 5)).toEqual(["read", "read", "read", "seats", "seats"]);
  expect(failures).toBe(3);
});
