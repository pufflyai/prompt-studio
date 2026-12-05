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
});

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
});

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
      recordDeliveryCommand.run(f.ctx, { ticket: "Parent", rebasedSha: f.rebased, mergeSha: amended, target: amended }),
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
        target: unrelated,
      }),
      "does not merge the rebased revision",
    );
  } finally {
    await f.cleanup();
  }
});

test("a local delivery compares binary content", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.git("checkout", "-b", "binary");
    await Bun.write(`${f.path}/image.bin`, new Uint8Array([0, 1, 2, 3]));
    await f.git("add", "image.bin");
    await f.git("commit", "-m", "binary");
    const submitted = await f.git("rev-parse", "HEAD");
    await putAttempt(f.storage, { ...f.attempt, revisions: [revision(f.base, submitted)] });
    await f.git("checkout", "-b", "binary-changed", f.base);
    await Bun.write(`${f.path}/image.bin`, new Uint8Array([0, 9, 9, 3]));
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
});
