import { describe, expect, test } from "bun:test";
import {
  type Delivery,
  type DeliveryAuthorization,
  type DeliveryJournal,
  type DeliveryTransport,
  deferAuthorization,
  dispatchDelivery,
  recoverDelivery,
  resolveDelivery,
} from "./delivery";

const target = { teamId: "T123", channelId: "C123", generation: 1 };

const fixture = () => {
  let current: Delivery = {
    id: "delivery-1",
    revision: 1,
    destination: "updates",
    target,
    status: "queued",
    attempts: 0,
    grantId: "grant-1",
    receipt: null,
    error: null,
    retryAt: null,
    createdAt: 0,
  };
  const writes: Delivery["status"][] = [];
  const journal: DeliveryJournal = {
    async read() {
      return structuredClone(current);
    },
    async save(previous, next) {
      if (current.revision !== previous.revision) return false;
      current = structuredClone(next);
      writes.push(next.status);
      return true;
    },
  };
  const attempt = (
    post: DeliveryTransport["post"],
    authorize: () => Promise<DeliveryAuthorization> = async () => true,
  ) =>
    dispatchDelivery({
      id: current.id,
      journal,
      transport: { post },
      authorize,
      loadText: async () => "Hi",
      now: () => 1,
    });
  return { journal, writes, attempt };
};

describe("outbound delivery journal", () => {
  test("claims before posting and concurrent attempts cannot post twice", async () => {
    const { attempt, writes } = fixture();
    let posts = 0;
    const post: DeliveryTransport["post"] = async (input) => {
      expect(writes).toEqual(["sending"]);
      expect(input).toMatchObject({
        target,
        text: "Hi",
        independent: true,
        deliveryId: "delivery-1",
        authorize: expect.any(Function),
      });
      posts++;
      return { kind: "delivered", messageId: "1710000000.000001" };
    };

    await Promise.all([attempt(post), attempt(post)]);
    expect(posts).toBe(1);
    expect(writes).toEqual(["sending", "delivered"]);
  });

  test("a lost response becomes uncertain and requires an explicit disposition", async () => {
    const { journal, attempt } = fixture();
    let posts = 0;
    const post: DeliveryTransport["post"] = async () => {
      posts++;
      throw new Error("raw error with sensitive content");
    };

    await attempt(post);
    const uncertain = await journal.read("delivery-1");
    expect(uncertain).toMatchObject({ status: "uncertain", error: "delivery_uncertain" });
    await attempt(post);
    expect(posts).toBe(1);
    expect(await resolveDelivery(journal, "delivery-1", uncertain!.revision, { kind: "abandon" })).toMatchObject({
      status: "abandoned",
      attempts: 1,
    });
  });

  test("interrupted sending is recovered without trying an external post", async () => {
    const { journal } = fixture();
    const queued = (await journal.read("delivery-1"))!;
    await journal.save(queued, { ...queued, revision: 2, status: "sending", attempts: 1 });
    await recoverDelivery(journal, "delivery-1");
    expect(await journal.read("delivery-1")).toMatchObject({ status: "uncertain", attempts: 1 });
  });

  test("a worker's own sending delivery whose outcome failed to save becomes uncertain without another post", async () => {
    const { journal } = fixture();
    let failSave = true;
    const failing: DeliveryJournal = {
      read: journal.read,
      async save(previous, next) {
        if (next.status === "delivered" && failSave) {
          failSave = false;
          throw new Error("storage unavailable");
        }
        return journal.save(previous, next);
      },
    };
    let posts = 0;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const post: DeliveryTransport["post"] = async () => {
      posts++;
      await held;
      return { kind: "delivered", messageId: "1710000000.000001" };
    };
    const attempt = () =>
      dispatchDelivery({
        id: "delivery-1",
        journal: failing,
        transport: { post },
        authorize: async () => true,
        loadText: async () => "Hi",
        workerId: "run-1",
        now: () => 1,
      });

    const first = attempt();
    while (posts === 0) await Bun.sleep(1);
    // The attempt in progress keeps its claim.
    expect(await attempt()).toMatchObject({ status: "sending" });
    release();
    await expect(first).rejects.toThrow("storage unavailable");
    expect(await journal.read("delivery-1")).toMatchObject({ status: "sending", workerId: "run-1" });

    expect(await attempt()).toMatchObject({ status: "uncertain", error: "delivery_uncertain", attempts: 1 });
    expect(await attempt()).toMatchObject({ status: "uncertain" });
    expect(posts).toBe(1);
  });

  test("revoked authority after the durable claim prevents any external call", async () => {
    const { attempt, journal } = fixture();
    let checks = 0;
    await attempt(
      async () => {
        throw new Error("the platform must not be called");
      },
      async () => ++checks === 1,
    );
    expect(checks).toBe(2);
    expect(await journal.read("delivery-1")).toMatchObject({ status: "failed", error: "access_denied" });
  });

  test("rate limiting remains safely retryable after the provider delay", async () => {
    const { attempt, journal } = fixture();
    let posts = 0;
    await attempt(async () => {
      posts++;
      return { kind: "rateLimited", retryAfterMs: 3000 };
    });
    expect(await journal.read("delivery-1")).toMatchObject({ status: "failed", retryAt: 3001, error: "rate_limited" });
    await attempt(async () => {
      posts++;
      return { kind: "delivered", messageId: "1710000000.000001" };
    });
    expect(posts).toBe(1);
  });
});

test("an unavailable receipt before or after a claim keeps the delivery queued", async () => {
  const { attempt, writes } = fixture();
  let posts = 0;
  const post: DeliveryTransport["post"] = async () => {
    posts++;
    return { kind: "delivered", messageId: "1710000000.000001" };
  };
  expect(await attempt(post, async () => "pending")).toMatchObject({ status: "queued", attempts: 0 });
  let checks = 0;
  expect(await attempt(post, async () => (++checks === 1 ? true : "pending"))).toMatchObject({
    status: "queued",
    attempts: 0,
  });
  expect(posts).toBe(0);
  expect(writes).toEqual(["sending", "queued"]);
  expect(await attempt(post)).toMatchObject({ status: "delivered", attempts: 1 });
  expect(posts).toBe(1);
});

test.each(["append", "stop"] as const)("a timestamp cannot confirm an uncertain stream %s", async (streamAction) => {
  const { journal } = fixture();
  const previous = (await journal.read("delivery-1"))!;
  const messageId = "1710000000.000001";
  await journal.save(previous, {
    ...previous,
    revision: 2,
    status: "uncertain",
    streamAction,
    expectedReceipt: messageId,
  });
  await expect(resolveDelivery(journal, "delivery-1", 2, { kind: "confirm", messageId })).rejects.toThrow(
    "only confirms the start",
  );
  expect(await resolveDelivery(journal, "delivery-1", 2, { kind: "abandon" })).toMatchObject({ status: "abandoned" });
});

test.each([
  true,
  false,
])("a confirmed rate limit before or after sleep retries once (sleep first %s)", async (sleepFirst) => {
  const { journal } = fixture();
  const current = (await journal.read("delivery-1"))!;
  await journal.save(current, { ...current, target: { ...target, threadTs: "1710000000.000001" } });
  let now = sleepFirst ? 20 * 60_000 : 1;
  let posts = 0;
  const attempt = () =>
    dispatchDelivery({
      id: current.id,
      journal,
      transport: {
        post: async () =>
          ++posts === 1
            ? { kind: "rateLimited", retryAfterMs: 3000 }
            : { kind: "delivered", messageId: "1710000000.000002" },
      },
      authorize: async () => true,
      loadText: async () => "Hi",
      now: () => now,
    });
  expect(await attempt()).toMatchObject({ retryAt: now + 3000 });
  now += 20 * 60_000;
  expect(await attempt()).toMatchObject({ status: "delivered" });
  await attempt();
  expect(posts).toBe(2);
});

test("authorization backoff cannot reopen a settled delivery or extend a manual retry", async () => {
  const { journal } = fixture();
  const original = (await journal.read("delivery-1"))!;
  const alert = { ...original, id: "alert-test" };
  await journal.save(original, alert);
  const manual = { ...alert, revision: 2, attempts: 1 };
  await journal.save(alert, manual);
  expect(await deferAuthorization(journal, manual)).toBeUndefined();
  const delivered = { ...manual, revision: 3, status: "delivered" as const, receipt: "1710000000.000002" };
  await journal.save(manual, delivered);
  expect(await deferAuthorization(journal, alert)).toBeUndefined();
  expect(await journal.read(alert.id)).toEqual(delivered);
});
