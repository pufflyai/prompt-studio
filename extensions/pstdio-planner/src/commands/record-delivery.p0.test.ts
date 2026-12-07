import { expect, test } from "bun:test";
import { putAttempt, readAttempt } from "../data/attempt-storage";
import { putTicket } from "../data/ticket-context.fixture";
import { attemptReadinessCommand } from "./attempt-readiness";
import { submitChangeRequestCommand } from "./change-requests";
import { recordDeliveryCommand } from "./record-delivery";
import { expectProcessFailure, stackSubmissionFixture } from "./stack-submission.fixture";
import { updateStackCommand } from "./update-stack";

const revision = (baseSha: string, headSha: string) => ({
  revision: 1,
  baseSha,
  headSha,
  changeRequestReportId: "report",
  submittedAt: new Date().toISOString(),
  submittedBy: { type: "agent" as const, id: "test", displayName: "Test" },
  reviews: [],
});

// The dependency is rebased, merged locally with --no-ff and marked Done. No PR exists.
async function rebasedLocalDelivery() {
  const f = await stackSubmissionFixture();
  const now = new Date().toISOString();
  await putTicket(f.storage, {
    id: "Parent",
    shorthand: "Parent",
    title: "Parent",
    content: "Parent",
    statusId: "done",
    dependsOn: [],
    archived: false,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  });
  await f.ticket("Child", ["Parent"]);
  await f.git("checkout", "-b", "parent");
  const submitted = await f.commit("parent.txt");
  await f.git("checkout", "-b", "child");
  await f.commit("child.txt");
  await f.git("checkout", "main");
  await f.commit("main-update.txt");
  await f.git("checkout", "-b", "parent-rebased", "parent");
  await f.git("rebase", "main");
  const rebased = await f.git("rev-parse", "HEAD");
  await f.git("checkout", "main");
  await f.git("merge", "--no-ff", "--no-edit", "parent-rebased");
  const merge = await f.git("rev-parse", "HEAD");
  await f.git("checkout", "child");
  await f.git("rebase", "--onto", "main", submitted);
  const head = await f.git("rev-parse", "HEAD");
  await putAttempt(f.storage, {
    ...f.attempt,
    workspaceId: "parent",
    workspaceShorthand: "Parent_A1",
    ticketId: "Parent",
    ticketShorthand: "Parent",
    implementationSessionId: "parent-owner",
    revisions: [revision(f.base, submitted)],
  });
  await putAttempt(f.storage, { ...f.attempt, base: { workspaceId: "parent", headSha: submitted } });
  return { ...f, submitted, rebased, merge, head };
}

test("a verified local delivery lets the dependent stack move to the target without replaying it", async () => {
  const f = await rebasedLocalDelivery();
  try {
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: f.merge })).toMatchObject({
      mode: "stacked",
      dependencyAttemptIds: ["parent"],
    });

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Parent",
      rebasedSha: f.rebased,
      mergeSha: f.merge,
      target: "main",
    });
    expect(recorded).toMatchObject({ submittedSha: f.submitted, rebasedSha: f.rebased, mergeSha: f.merge });

    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: f.merge })).toMatchObject({
      decision: "ready",
      mode: "main",
      baseHeadSha: f.merge,
      dependencyAttemptIds: [],
    });
    const updated = await updateStackCommand.run(f.ctx, {
      workspaceId: "child",
      implementationSessionId: "owner",
      expectedHeadSha: f.head,
      base: f.merge,
    });
    expect(updated).toMatchObject({ headSha: f.head, base: { workspaceId: null, headSha: f.merge } });
    expect(await f.git("rev-parse", "HEAD")).toBe(f.head);

    const submitted = await submitChangeRequestCommand.run(f.ctx, await f.params());
    expect(submitted.revisions.at(-1)).toMatchObject({ baseSha: f.merge, headSha: f.head });
    expect((await readAttempt(f.storage, "child"))?.base).toEqual({ workspaceId: null, headSha: f.merge });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery needs a target-reachable merge of the reviewed changes", async () => {
  const f = await rebasedLocalDelivery();
  try {
    await f.git("checkout", "-b", "unmerged", "main");
    const unmerged = await f.commit("unmerged.txt");
    await f.git("checkout", "child");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, { ticket: "Parent", rebasedSha: f.rebased, mergeSha: unmerged, target: "main" }),
      "not reachable from the target",
    );

    await f.git("checkout", "-b", "changed", f.submitted);
    await f.git("rebase", "main~1");
    await f.commit("conflict-resolution.txt");
    const changed = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "changed");
    const changedMerge = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "child");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, {
        ticket: "Parent",
        rebasedSha: changed,
        mergeSha: changedMerge,
        target: "main",
      }),
      "differ from the submitted revision",
    );
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: "main" })).toMatchObject({
      mode: "stacked",
    });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery refuses changes made in the merge commit or an unrelated merge", async () => {
  const f = await rebasedLocalDelivery();
  try {
    await f.git("checkout", "-b", "amended", "main~1");
    await f.git("merge", "--no-ff", "--no-commit", f.rebased);
    await Bun.write(`${f.path}/merge-edit.txt`, "merge-edit.txt");
    await f.git("add", "merge-edit.txt");
    await f.git("commit", "--no-edit");
    const amended = await f.git("rev-parse", "HEAD");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, {
        ticket: "Parent",
        rebasedSha: f.rebased,
        mergeSha: amended,
        target: "amended",
      }),
      "differ from the submitted revision",
    );

    await f.git("checkout", "-b", "unrelated", "main");
    await f.git("checkout", "-b", "side");
    await f.commit("side.txt");
    await f.git("checkout", "unrelated");
    await f.git("merge", "--no-ff", "--no-edit", "side");
    const unrelated = await f.git("rev-parse", "HEAD");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, {
        ticket: "Parent",
        rebasedSha: f.rebased,
        mergeSha: unrelated,
        target: "unrelated",
      }),
      "does not merge the rebased revision",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery compares binary content", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.git("checkout", "-b", "binary");
    await Bun.write(`${f.path}/image.bin`, new Uint8Array([0, 0x80, 0xff]));
    await f.git("add", "image.bin");
    await f.git("commit", "-m", "binary");
    const submitted = await f.git("rev-parse", "HEAD");
    await putAttempt(f.storage, { ...f.attempt, revisions: [revision(f.base, submitted)] });
    await f.git("checkout", "-b", "binary-changed", f.base);
    await Bun.write(`${f.path}/image.bin`, new Uint8Array([0, 0x81, 0xfe]));
    await f.git("add", "image.bin");
    await f.git("commit", "-m", "binary");
    const changed = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.commit("main-update.txt");
    await f.git("merge", "--no-ff", "--no-edit", "binary-changed");
    const merge = await f.git("rev-parse", "HEAD");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, { ticket: "Child", rebasedSha: changed, mergeSha: merge, target: "main" }),
      "differ from the submitted revision",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery refuses a reviewed line moved elsewhere in the file", async () => {
  const f = await stackSubmissionFixture();
  try {
    const lines = Array.from({ length: 12 }, (_, index) => `line ${index}`);
    const write = (content: string[]) => Bun.write(`${f.path}/guard.txt`, `${content.join("\n")}\n`);
    await write(lines);
    await f.git("add", "guard.txt");
    await f.git("commit", "-m", "lines");
    const base = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "-b", "reviewed");
    await write([...lines.slice(0, 2), "CHECK", ...lines.slice(2)]);
    await f.git("commit", "-am", "check");
    await putAttempt(f.storage, { ...f.attempt, revisions: [revision(base, await f.git("rev-parse", "HEAD"))] });
    await f.git("checkout", "-b", "moved", base);
    await write([...lines.slice(0, 10), "CHECK", ...lines.slice(10)]);
    await f.git("commit", "-am", "check");
    const moved = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.commit("main-update.txt");
    await f.git("merge", "--no-ff", "--no-edit", "moved");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, {
        ticket: "Child",
        rebasedSha: moved,
        mergeSha: await f.git("rev-parse", "HEAD"),
        target: "main",
      }),
      "differ from the submitted revision",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("one local merge delivers a rebased chain of stacked prerequisites", async () => {
  const f = await rebasedLocalDelivery();
  try {
    // Root <- Parent <- Child: Parent was submitted on Root's unmerged revision.
    await f.ticket("Root");
    const parent = (await readAttempt(f.storage, "parent"))!;
    await putTicket(f.storage, {
      id: "Parent",
      shorthand: "Parent",
      title: "Parent",
      content: "Parent",
      statusId: "done",
      dependsOn: ["Root"],
      archived: false,
      sortOrder: 0,
      createdAt: parent.createdAt,
      updatedAt: parent.createdAt,
    });
    await f.git("checkout", "-b", "root", f.base);
    const root = await f.commit("root.txt");
    await f.git("checkout", "-b", "stacked-parent");
    const stacked = await f.commit("stacked-parent.txt");
    await putAttempt(f.storage, {
      ...parent,
      workspaceId: "root",
      workspaceShorthand: "Root_A1",
      ticketId: "Root",
      ticketShorthand: "Root",
      revisions: [revision(f.base, root)],
    });
    await putAttempt(f.storage, { ...parent, revisions: [revision(root, stacked)] });
    await f.git("checkout", "-b", "stacked-rebased");
    await f.git("rebase", "main");
    const rebased = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "stacked-rebased");
    const merge = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "child");
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "stacked",
    });

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Parent",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets).toEqual(["Parent", "Root"]);
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "main",
      dependencyAttemptIds: [],
    });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("automation cannot record a delivery", async () => {
  const f = await rebasedLocalDelivery();
  try {
    await expectProcessFailure(
      recordDeliveryCommand.run({ ...f.ctx, source: "automation" } as typeof f.ctx, {
        ticket: "Parent",
        rebasedSha: f.rebased,
        mergeSha: f.merge,
        target: "main",
      }),
      "Automation cannot record",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);

const putSubmitted = async (
  f: Awaited<ReturnType<typeof stackSubmissionFixture>>,
  ticket: string,
  revisions: ReturnType<typeof revision>[],
) =>
  putAttempt(f.storage, {
    ...f.attempt,
    workspaceId: ticket.toLowerCase(),
    workspaceShorthand: `${ticket}_A1`,
    ticketId: ticket,
    ticketShorthand: ticket,
    implementationSessionId: `${ticket}-owner`,
    revisions: revisions.map((value, index) => ({ ...value, revision: index + 1 })),
  });

test("a local delivery records prerequisites that update-stack merged into the delivered revision", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.ticket("Pone");
    await f.ticket("Ptwo");
    await f.ticket("Alpha", ["Pone", "Ptwo"]);
    await f.ticket("Child", ["Alpha"]);
    await f.git("checkout", "-b", "pone");
    const pone = await f.commit("pone.txt");
    await f.git("checkout", "-b", "ptwo", f.base);
    const ptwo = await f.commit("ptwo.txt");
    await f.git("checkout", "-b", "alpha", f.base);
    await f.git("merge", "--no-ff", "--no-edit", "pone");
    await f.git("merge", "--no-ff", "--no-edit", "ptwo");
    const alpha = await f.commit("alpha.txt");
    await putSubmitted(f, "Pone", [revision(f.base, pone)]);
    await putSubmitted(f, "Ptwo", [revision(f.base, ptwo)]);
    await putSubmitted(f, "Alpha", [revision(f.base, alpha)]);
    await f.git("checkout", "-b", "child");
    await f.commit("child.txt");
    await putAttempt(f.storage, { ...f.attempt, base: { workspaceId: "alpha", headSha: alpha } });
    await f.git("checkout", "-b", "alpha-rebased", "alpha");
    await f.git("checkout", "main");
    await f.commit("main-update.txt");
    await f.git("checkout", "alpha-rebased");
    await f.git("rebase", "main");
    const rebased = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "alpha-rebased");
    const merge = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "child");
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "stacked",
    });

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Alpha",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets.toSorted()).toEqual(["Alpha", "Pone", "Ptwo"]);
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "main",
      dependencyAttemptIds: [],
    });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery accepts a stack on an earlier revision of a prerequisite that was delivered later", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.ticket("Root");
    await f.ticket("Parent", ["Root"]);
    await f.ticket("Child", ["Parent"]);
    await f.git("checkout", "-b", "root");
    const first = await f.commit("root.txt");
    await f.git("checkout", "-b", "parent");
    const parent = await f.commit("parent.txt");
    await f.git("checkout", "root");
    const second = await f.commit("root-fix.txt");
    await putSubmitted(f, "Root", [revision(f.base, first), revision(f.base, second)]);
    await putSubmitted(f, "Parent", [revision(first, parent)]);
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "root");
    await f.git("checkout", "-b", "parent-rebased", "parent");
    await f.git("rebase", "main");
    const rebased = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "parent-rebased");
    const merge = await f.git("rev-parse", "HEAD");

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Parent",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets).toEqual(["Parent"]);
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "main",
    });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery refuses code from a superseded prerequisite revision", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.ticket("Root");
    await f.ticket("Parent", ["Root"]);
    await f.git("checkout", "-b", "root-first");
    const first = await f.commit("debug-superseded.txt");
    await f.git("checkout", "-b", "parent");
    const parent = await f.commit("parent.txt");
    await f.git("checkout", "-b", "root-second", f.base);
    const second = await f.commit("root.txt");
    await putSubmitted(f, "Root", [revision(f.base, first), revision(f.base, second)]);
    await putSubmitted(f, "Parent", [revision(first, parent)]);
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "root-second");
    await f.git("checkout", "-b", "parent-rebased", "parent");
    await f.git("rebase", "main");
    const rebased = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "parent-rebased");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, {
        ticket: "Parent",
        rebasedSha: rebased,
        mergeSha: await f.git("rev-parse", "HEAD"),
        target: "main",
      }),
      "differ from the submitted revision",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery accepts a clean dependent of a prerequisite whose delivery resolved a conflict", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.ticket("Root");
    await f.ticket("Parent", ["Root"]);
    await f.ticket("Child", ["Parent"]);
    await Bun.write(`${f.path}/shared.txt`, "original");
    await f.git("add", "shared.txt");
    await f.git("commit", "-m", "shared");
    const base = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "-b", "root-first");
    await Bun.write(`${f.path}/shared.txt`, "root");
    await f.git("commit", "-am", "root");
    const first = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "-b", "parent");
    const parent = await f.commit("parent.txt");
    await f.git("checkout", "main");
    await Bun.write(`${f.path}/shared.txt`, "main");
    await f.git("commit", "-am", "main");
    await f.git("checkout", "-b", "root-second");
    await Bun.write(`${f.path}/shared.txt`, "main and root");
    await f.git("commit", "-am", "root resolved");
    const second = await f.git("rev-parse", "HEAD");
    await putSubmitted(f, "Root", [revision(base, first), revision(base, second)]);
    await putSubmitted(f, "Parent", [revision(first, parent)]);
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "root-second");
    await f.git("checkout", "-b", "parent-rebased", "parent");
    await f.git("rebase", "--onto", "main", first);
    const rebased = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await f.git("merge", "--no-ff", "--no-edit", "parent-rebased");
    const merge = await f.git("rev-parse", "HEAD");

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Parent",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets).toEqual(["Parent"]);
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "main",
    });
  } finally {
    await f.cleanup();
  }
}, 20_000);

const twoPrerequisites = async () => {
  const f = await stackSubmissionFixture();
  await f.ticket("Pone");
  await f.ticket("Ptwo");
  await f.ticket("Alpha", ["Pone", "Ptwo"]);
  await f.ticket("Child", ["Alpha"]);
  await f.git("checkout", "-b", "pone");
  const pone = await f.commit("pone.txt");
  await f.git("checkout", "-b", "ptwo", f.base);
  const ptwo = await f.commit("ptwo.txt");
  await putSubmitted(f, "Pone", [revision(f.base, pone)]);
  await putSubmitted(f, "Ptwo", [revision(f.base, ptwo)]);
  return f;
};

const deliverRebased = async (f: Awaited<ReturnType<typeof stackSubmissionFixture>>, branch: string) => {
  await f.git("checkout", "main");
  await f.commit(`main-${branch}.txt`);
  await f.git("checkout", "-b", `${branch}-rebased`, branch);
  await f.git("rebase", "main");
  const rebased = await f.git("rev-parse", "HEAD");
  await f.git("checkout", "main");
  await f.git("merge", "--no-ff", "--no-edit", `${branch}-rebased`);
  return { rebased, merge: await f.git("rev-parse", "HEAD") };
};

test("a local delivery follows Planner's combined dependency base", async () => {
  const f = await twoPrerequisites();
  try {
    // prepareDependencyBase combines unmerged prerequisites into one base commit.
    await f.git("checkout", "-b", "alpha", f.base);
    await f.git("merge", "--no-ff", "--no-edit", "pone");
    await f.git("merge", "--no-ff", "--no-edit", "ptwo");
    const combined = await f.git("rev-parse", "HEAD");
    const alpha = await f.commit("alpha.txt");
    await putSubmitted(f, "Alpha", [revision(combined, alpha)]);
    const { rebased, merge } = await deliverRebased(f, "alpha");

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Alpha",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets.toSorted()).toEqual(["Alpha", "Pone", "Ptwo"]);
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery replays prerequisites that share a base in dependency order", async () => {
  const f = await stackSubmissionFixture();
  try {
    // Z and X are stacked on Y, and Z edits a file only Y creates. The combined base reaches Y through
    // X before it reaches Z, so discovery order alone would replay Z before Y.
    await f.ticket("Yone");
    await f.ticket("Zone", ["Yone"]);
    await f.ticket("Wone");
    await f.ticket("Xone", ["Yone"]);
    await f.ticket("Alpha", ["Zone", "Wone", "Xone"]);
    await f.git("checkout", "-b", "yone", f.base);
    const yone = await f.commit("y.txt");
    await f.git("checkout", "-b", "zone");
    await Bun.write(`${f.path}/y.txt`, "changed by Z");
    await f.git("commit", "-am", "z");
    const zone = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "-b", "wone", f.base);
    const wone = await f.commit("w.txt");
    await f.git("checkout", "-b", "xone", "yone");
    const xone = await f.commit("x.txt");
    await putSubmitted(f, "Yone", [revision(f.base, yone)]);
    await putSubmitted(f, "Zone", [revision(yone, zone)]);
    await putSubmitted(f, "Wone", [revision(f.base, wone)]);
    await putSubmitted(f, "Xone", [revision(yone, xone)]);
    await f.git("checkout", "-b", "alpha", f.base);
    for (const branch of ["yone", "zone", "wone", "xone"]) await f.git("merge", "--no-ff", "--no-edit", branch);
    const combined = await f.git("rev-parse", "HEAD");
    const alpha = await f.commit("alpha.txt");
    await putSubmitted(f, "Alpha", [revision(combined, alpha)]);
    const { rebased, merge } = await deliverRebased(f, "alpha");

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Alpha",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets.toSorted()).toEqual(["Alpha", "Wone", "Xone", "Yone", "Zone"]);
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery records a prerequisite whose code the delivered revision reworked, like a plain merge", async () => {
  const f = await twoPrerequisites();
  try {
    await f.git("checkout", "-b", "alpha", f.base);
    await f.git("merge", "--no-ff", "--no-edit", "pone");
    await f.git("rm", "-q", "pone.txt");
    await f.git("commit", "-m", "remove pone");
    const alpha = await f.commit("alpha.txt");
    await putSubmitted(f, "Alpha", [revision(f.base, alpha)]);
    const { rebased, merge } = await deliverRebased(f, "alpha");

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Alpha",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets.toSorted()).toEqual(["Alpha", "Pone"]);
  } finally {
    await f.cleanup();
  }
}, 20_000);

// Root was rebased and merged earlier without a record; Parent was submitted on Root's old head.
const unrecordedRootDelivery = async (mainEdit: string) => {
  const f = await stackSubmissionFixture();
  await f.ticket("Root");
  await f.ticket("Parent", ["Root"]);
  await f.ticket("Child", ["Parent"]);
  await Bun.write(`${f.path}/root.txt`, "a\nb\nc\nd\ne\nf\ng\n");
  await f.git("add", "root.txt");
  await f.git("commit", "-m", "file");
  const base = await f.git("rev-parse", "HEAD");
  await f.git("checkout", "-b", "root");
  await Bun.write(`${f.path}/root.txt`, "a\nROOT\nc\nd\ne\nf\ng\n");
  await f.git("commit", "-am", "root");
  const root = await f.git("rev-parse", "HEAD");
  await f.git("checkout", "-b", "parent");
  const parent = await f.commit("parent.txt");
  await putSubmitted(f, "Root", [revision(base, root)]);
  await putSubmitted(f, "Parent", [revision(root, parent)]);
  await f.git("checkout", "main");
  await f.commit("main-update.txt");
  await f.git("checkout", "-b", "root-rebased", "root");
  await f.git("rebase", "main");
  await f.git("checkout", "main");
  await f.git("merge", "--no-ff", "--no-edit", "root-rebased");
  await Bun.write(`${f.path}/root.txt`, mainEdit);
  await f.git("commit", "-am", "main edit");
  await f.git("checkout", "-b", "parent-rebased", "parent");
  await f.git("rebase", "--onto", "main", root);
  const rebased = await f.git("rev-parse", "HEAD");
  await f.git("checkout", "main");
  await f.git("merge", "--no-ff", "--no-edit", "parent-rebased");
  return { f, rebased, merge: await f.git("rev-parse", "HEAD") };
};

test("a local delivery records an earlier unrecorded prerequisite merge found on the target", async () => {
  const { f, rebased, merge } = await unrecordedRootDelivery("a\nROOT\nc\nd\ne\nf\nG\n");
  try {
    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Parent",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets).toEqual(["Parent", "Root"]);
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({ mode: "main" });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery names a prerequisite whose changes no longer apply to the target", async () => {
  const { f, rebased, merge } = await unrecordedRootDelivery("a\nROOT and main\nc\nd\ne\nf\ng\n");
  try {
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, { ticket: "Parent", rebasedSha: rebased, mergeSha: merge, target: "main" }),
      "prerequisite Root do not apply",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a stack delivery records a prerequisite whose lines the dependent changed", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.ticket("Root");
    await f.ticket("Parent", ["Root"]);
    await f.ticket("Child", ["Parent", "Root"]);
    await f.git("checkout", "-b", "root");
    await Bun.write(`${f.path}/f.txt`, "return 1\n");
    await f.git("add", "f.txt");
    await f.git("commit", "-m", "root");
    const root = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "-b", "parent");
    await Bun.write(`${f.path}/f.txt`, "return 2\n");
    await f.git("commit", "-am", "parent");
    const parent = await f.git("rev-parse", "HEAD");
    await putSubmitted(f, "Root", [revision(f.base, root)]);
    await putSubmitted(f, "Parent", [revision(root, parent)]);
    const { rebased, merge } = await deliverRebased(f, "parent");

    const recorded = await recordDeliveryCommand.run(f.ctx, {
      ticket: "Parent",
      rebasedSha: rebased,
      mergeSha: merge,
      target: "main",
    });
    expect(recorded.deliveredTickets).toEqual(["Parent", "Root"]);
    expect(await attemptReadinessCommand.run(f.ctx, { ticket: "Child", base: merge })).toMatchObject({
      mode: "main",
      dependencyAttemptIds: [],
    });
  } finally {
    await f.cleanup();
  }
}, 20_000);

test("a local delivery refuses a rebased revision that does not carry the submitted changes", async () => {
  const f = await rebasedLocalDelivery();
  try {
    // The merge commit itself carries Parent's change; the merged branch is unrelated and cancelled out.
    await f.git("checkout", "-b", "unrelated", "main~1");
    const unrelated = await f.commit("unrelated.txt");
    await f.git("checkout", "-b", "forged", "main~1");
    await f.git("merge", "--no-ff", "--no-commit", "unrelated");
    await f.git("rm", "-q", "-f", "unrelated.txt");
    await f.git("checkout", f.rebased, "--", "parent.txt");
    await f.git("commit", "--no-edit");
    await expectProcessFailure(
      recordDeliveryCommand.run(f.ctx, {
        ticket: "Parent",
        rebasedSha: unrelated,
        mergeSha: await f.git("rev-parse", "HEAD"),
        target: "forged",
      }),
      "does not carry exactly the submitted changes",
    );
  } finally {
    await f.cleanup();
  }
}, 20_000);
