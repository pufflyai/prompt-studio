import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import {
  confirmNativeInputs,
  nativeSubmissionIndex,
  readNativeSubmissions,
  saveNativeSubmission,
} from "./native-submission";
import { watchConversation } from "./watch";
import { createWatchObservationFixture } from "./watch-observation.test-fixture";

for (const concurrent of [false, true]) {
  test(`only the invoking host receives a failed native input (${concurrent ? "concurrent" : "sequential"} watchers)`, async () => {
    const storage = createMemoryStorage({ indexes: [nativeSubmissionIndex] });
    const owner = makeCommandContext({ storage, params: {} });
    const other = makeCommandContext({ storage, params: {} });
    owner.sessions.get = other.sessions.get = async () => ({ status: "failed", lastRequestStarted: "native" }) as never;
    const failed = { text: "/fail", attachments: [], values: {} };
    await saveNativeSubmission(
      owner,
      "s",
      { draft: failed, operation: { kind: "command", text: "/fail" } },
      "before",
      true,
      "native",
      "owner",
    );
    const received: string[] = [];
    const settle = (ctx: typeof owner, client: string) =>
      confirmNativeInputs(
        ctx,
        "s",
        { status: "failed", lastRequestStarted: "native" },
        async () => {
          received.push(client);
          await Promise.resolve();
          return true;
        },
        client,
      );
    if (concurrent) await Promise.all([settle(other, "other"), settle(owner, "owner")]);
    else {
      await settle(other, "other");
      expect((await readNativeSubmissions(owner, "s"))[0]?.value.state).toBe("pending");
      await settle(owner, "owner");
    }
    expect(received).toEqual(["owner"]);
    expect((await readNativeSubmissions(owner, "s"))[0]?.value.state).toBe("recovered");
    await settle(owner, "owner");
    expect(received).toEqual(["owner"]);
  });
}

test("a different native watch cannot consume the invoking host's failed input", async () => {
  const owner = createWatchObservationFixture(),
    other = createWatchObservationFixture();
  for (const f of [owner, other]) {
    f.session.status = "failed";
    f.session.lastRequestStarted = "2026-11-28T22:00:00Z";
  }
  const failed = { text: "/fail", attachments: [], values: {} };
  await saveNativeSubmission(
    owner.ctx,
    "s",
    { draft: failed, operation: { kind: "command", text: "/fail" } },
    "before",
    true,
    "2026-11-28T22:00:00Z",
    "owner",
  );
  const watchingOther = watchConversation(
    { ...other.ctx, storage: owner.ctx.storage },
    { type: "session", id: "s" },
    "other",
  );
  let watchingOwner: Promise<void> | undefined;
  try {
    await other.connected;
    expect(other.frames.some((frame) => "recoverDraft" in frame)).toBe(false);
    expect((await readNativeSubmissions(owner.ctx, "s"))[0]?.value.state).toBe("pending");
    watchingOwner = watchConversation(owner.ctx, { type: "session", id: "s" }, "owner");
    await owner.connected;
    expect(owner.frames.filter((frame) => "recoverDraft" in frame)).toEqual([
      { revision: expect.any(Number), recoverDraft: failed },
    ]);
    expect(other.frames.some((frame) => "recoverDraft" in frame)).toBe(false);
    expect((await readNativeSubmissions(owner.ctx, "s"))[0]?.value.state).toBe("recovered");
  } finally {
    owner.controller.abort();
    other.controller.abort();
    await Promise.all([watchingOther, watchingOwner]);
  }
});

test("an input storage change restores a fast failure observed after the cached session", async () => {
  const f = createWatchObservationFixture();
  const watchedRequest = "2026-11-28T22:00:00Z";
  const failedRequest = "2026-11-28T22:00:01Z";
  f.session.lastRequestStarted = watchedRequest;
  const watching = watchConversation(f.ctx, { type: "session", id: "s" }, "owner");
  const draft = { text: "/fail", attachments: [], values: {} };
  try {
    await f.connected;
    f.session.status = "failed";
    f.session.lastRequestStarted = failedRequest;
    // The receipt's storage hint can arrive before a refresh of the cached session.
    await saveNativeSubmission(
      f.ctx,
      "s",
      { draft, operation: { kind: "command", text: "/fail" } },
      watchedRequest,
      true,
      failedRequest,
      "owner",
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(f.frames.filter((frame) => "recoverDraft" in frame)).toEqual([
      { revision: expect.any(Number), recoverDraft: draft },
    ]);
    expect(f.frames).toContainEqual({
      revision: expect.any(Number),
      snapshot: expect.objectContaining({
        notice: "Native command /fail failed. Check the conversation before retrying.",
      }),
    });
    expect((await readNativeSubmissions(f.ctx, "s"))[0]?.value.state).toBe("recovered");
  } finally {
    f.controller.abort();
    await watching;
  }
});
