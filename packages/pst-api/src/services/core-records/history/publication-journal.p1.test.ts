import { expect, test } from "bun:test";
import { historyAccount } from "./history.fixture";
import { publicationFixture } from "./publication-coordinator.fixture";

test("a source publication view captures once and leaves a newer revision for the global journal", async () => {
  const state = await publicationFixture();
  try {
    state.local.sessions.create({ id: "first", project_id: "p", title: "First" });
    state.local.sessions.create({ id: "second", project_id: "p", title: "Second" });
    const change = state.local.history.change("session", "first")!;
    const { createHistoryPublicationJournal } = await import("./publication-journal");
    const journal = createHistoryPublicationJournal({
      journal: state.local.history,
      source: change,
      owner: historyAccount,
      adoption: await state.privateOwner(),
    });
    expect(journal.pending(200)).toEqual([change]);
    expect(journal.capture(change.kind, change.id, change.revision, historyAccount)?.row?.id).toBe("first");
    state.local.sessions.archive("first");
    expect(journal.ack(change.kind, change.id, change.revision, historyAccount)).toBe(false);
    expect(journal.pending()).toEqual([]);
    expect(journal.capture(change.kind, change.id, change.revision, historyAccount)).toBeNull();
    expect(state.local.history.pending()).toHaveLength(2);
    expect(state.local.history.owner("session", "second")).toBeNull();
  } finally {
    await state.close();
  }
});

test("the capture point refuses a revoked adoption lease and respects a later permanent claim", async () => {
  const state = await publicationFixture();
  try {
    state.local.sessions.create({ id: "source", project_id: "p", title: "First sign-in" });
    const source = state.local.history.change("session", "source")!;
    const lease = (await state.privateOwner())!;
    const { createHistoryPublicationJournal } = await import("./publication-journal");
    const journal = createHistoryPublicationJournal({
      journal: state.local.history,
      source,
      owner: historyAccount,
      adoption: lease,
    });
    journal.pending();
    await state.signIn("bob");
    expect(lease.signal.aborted).toBe(true);
    expect(journal.capture(source.kind, source.id, source.revision, historyAccount)).toBeNull();
    expect(state.local.history.owner(source.kind, source.id)).toBeNull();
    const bob = { ...historyAccount, accountId: "bob" };
    const claimed = createHistoryPublicationJournal({
      journal: state.local.history,
      source,
      owner: bob,
      adoption: lease,
    });
    claimed.pending();
    state.local.history.claim(source.kind, source.id, "p", bob);
    expect(claimed.capture(source.kind, source.id, source.revision, bob)?.row?.id).toBe("source");
    expect(state.local.history.owner(source.kind, source.id)?.owner).toEqual(bob);
  } finally {
    await state.close();
  }
});

test("the source view honors the journal keyset and delegates only its captured owner and revision", async () => {
  const state = await publicationFixture();
  try {
    state.local.sessions.create({ id: "a", project_id: "p", title: "Earlier" });
    state.local.sessions.create({ id: "é", project_id: "p", title: "Later" });
    const { createHistoryPublicationJournal } = await import("./publication-journal");
    const source = state.local.history.change("session", "é")!;
    const input = { journal: state.local.history, source, owner: historyAccount, adoption: await state.privateOwner() };
    const skipped = createHistoryPublicationJournal(input);
    expect(skipped.pending(1, source)).toEqual([]);
    expect(skipped.pending()).toEqual([]);
    const journal = createHistoryPublicationJournal(input);
    expect(() => journal.pending(201)).toThrow("Invalid local history page");
    expect(journal.pending(1, { kind: "session", id: "a" })).toEqual([source]);
    expect(journal.capture("session", "a", source.revision, historyAccount)).toBeNull();
    expect(journal.capture(source.kind, source.id, source.revision, historyAccount)).not.toBeNull();
    expect(journal.ack(source.kind, source.id, source.revision + 1, historyAccount)).toBe(false);
    expect(journal.ack(source.kind, source.id, source.revision, { ...historyAccount, accountId: "bob" })).toBe(false);
    expect(journal.ack(source.kind, source.id, source.revision, historyAccount)).toBe(true);
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["a"]);
  } finally {
    await state.close();
  }
});
