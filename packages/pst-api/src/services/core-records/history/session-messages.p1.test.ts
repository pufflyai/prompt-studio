import { expect, spyOn, test } from "bun:test";
import { sessionLogVersion } from "../../personal-history/log-publication";
import { sessionReadsFixture } from "./session-reads.fixture";

test("a remote conversation reads the selected device's file-backed checkpoint after restart", async () => {
  const f = await sessionReadsFixture();
  try {
    const messages = [{ id: "first", role: "user", parts: [{ type: "text" as const, text: "é".repeat(680000) }] }];
    const file = await f.checkpoint("checkpoint", messages);
    const { value } = await f.session("session", { fileId: file.id });
    expect(value.transcript?.chunks.length).toBeGreaterThan(1);
    await f.reopen();
    const reader = f.reader();
    const version = sessionLogVersion(value.row);
    expect(await reader.messagesReady("session", "p", "stale")).toBe(false);
    expect(await reader.messagesReady("session", "p", version)).toBe(true);
    const transcript = await reader.messages("session", "p");
    expect(transcript?.length).toBe(1);
    expect(transcript?.[0]?.parts[0]).toEqual(messages[0]!.parts[0]!);
    expect(await reader.messages("session", "unrelated")).toBeNull();
    const switched = f.base.holdStatus("bob");
    await switched.entered;
    switched.release();
    await f.base.identity.read();
    expect(await reader.messages("session", "p")).toBeNull();
    expect(await reader.messagesReady("session", "p", version)).toBe(false);
  } finally {
    await f.close();
  }
});

test("checkpoint validation runs only on explicit message reads and fails closed on malformed data", async () => {
  const f = await sessionReadsFixture();
  try {
    const file = await f.checkpoint("invalid");
    const { value } = await f.session("session", { fileId: file.id });
    const reader = f.reader();
    expect(await reader.getSession("session", "p")).not.toBeNull();
    await expect(reader.messages("session", "p")).rejects.toThrow();
    await expect(reader.messagesReady("session", "p", sessionLogVersion(value.row))).rejects.toThrow();
  } finally {
    await f.close();
  }
});

test("changing accounts while reading a transcript cannot deliver the previous account's bytes", async () => {
  const f = await sessionReadsFixture();
  const manager = f.base.state.manager.records;
  const forAssets = manager.forAssets;
  const blocked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    const file = await f.checkpoint("checkpoint", [{ id: "private", role: "user", parts: [] }]);
    await f.session("session", { fileId: file.id });
    const reader = f.reader();
    const assets = spyOn(manager, "forAssets").mockImplementation((owner) => {
      const real = forAssets(owner);
      return {
        ...real,
        async read(asset) {
          const stream = await real.read(asset);
          blocked.resolve();
          await release.promise;
          return stream;
        },
      };
    });
    try {
      const pending = reader.messages("session", "p");
      await blocked.promise;
      const switchAccount = f.base.holdStatus("bob");
      await switchAccount.entered;
      switchAccount.release();
      await f.base.identity.read();
      release.resolve();
      expect(await pending).toBeNull();
    } finally {
      release.resolve();
      assets.mockRestore();
    }
  } finally {
    await f.close();
  }
});
