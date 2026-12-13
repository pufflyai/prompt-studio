import { describe, expect, test } from "bun:test";
import {
  type Delivery,
  type DeliveryAuthorization,
  type DeliveryJournal,
  type DeliveryTransport,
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
      expect(input).toEqual({ target, text: "Hi" });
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
