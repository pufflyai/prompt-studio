import { expect, test } from "bun:test";
import { loadAttemptReadiness } from "../commands/attempt-readiness";
import { stackSubmissionFixture } from "../commands/stack-submission.fixture";
import { gitMergedHook, MERGE_COMPLETION_RECEIPTS } from "../hooks/git-merged";
import { recordSubmittedMerge } from "./attempt-merges";
import { attemptEventsCollection, attemptSelectionsCollection, putAttempt } from "./attempt-storage";
import { ticketsCollection } from "./collections";
import { withWriteGuard } from "./write-guard";

test.each([
  false,
  true,
])("recorded delivery keeps rebased metadata with the submitted revision (%s)", async (recorded) => {
  const f = await stackSubmissionFixture();
  try {
    const submitted = await f.commit("submitted.txt");
    const delivered = await f.commit("delivered.txt");
    const attempt = {
      ...f.attempt,
      revisions: [
        {
          revision: 1,
          baseSha: f.base,
          headSha: submitted,
          changeRequestReportId: "merge-report",
          submittedAt: new Date().toISOString(),
          submittedBy: { type: "agent" as const, id: "owner", displayName: "Owner" },
          reviews: [],
        },
      ],
    };
    if (recorded) await recordSubmittedMerge(f.ctx, attempt, delivered);
    await recordSubmittedMerge(f.ctx, attempt, delivered, { rebasedSha: delivered });
    await recordSubmittedMerge(f.ctx, attempt, delivered);
    expect(await attemptEventsCollection(f.storage).list()).toEqual([
      expect.objectContaining({
        type: "attempt_merged",
        commitSha: delivered,
        metadata: { headSha: submitted, rebasedSha: delivered },
      }),
    ]);
  } finally {
    await f.cleanup();
  }
});

test("a recorded squash merge satisfies code dependencies only in targets containing it", async () => {
  const f = await stackSubmissionFixture();
  try {
    await f.ticket("Parent");
    await f.ticket("Child", ["Parent"]);
    await f.git("checkout", "-b", "parent");
    const parentHead = await f.commit("parent.txt");
    await putAttempt(f.storage, {
      ...f.attempt,
      workspaceId: "parent",
      ticketId: "Parent",
      revisions: [
        {
          revision: 1,
          baseSha: f.base,
          headSha: parentHead,
          changeRequestReportId: "parent-report",
          submittedAt: new Date().toISOString(),
          submittedBy: { type: "agent", id: "parent-owner", displayName: "Owner" },
          reviews: [],
        },
      ],
    });
    await f.git("checkout", "main");
    await f.git("merge", "--squash", "parent");
    await f.git("commit", "-m", "Squash dependency");
    const squash = await f.git("rev-parse", "HEAD");
    await gitMergedHook.run(f.ctx as never, {
      projectId: f.ctx.projectId,
      repoPath: f.path,
      workspace: { id: "parent", anchors_json: [{ type: "ticket", id: "Parent" }] } as never,
    });
    expect(await attemptEventsCollection(f.storage).list()).toContainEqual(
      expect.objectContaining({ type: "attempt_merged", commitSha: squash, metadata: { headSha: parentHead } }),
    );
    expect((await loadAttemptReadiness(f.ctx, "Child", { base: "main" })).readiness).toMatchObject({
      mode: "main",
      dependencyAttemptIds: [],
    });
    await f.git("reset", "--hard", f.base);
    expect((await loadAttemptReadiness(f.ctx, "Child", { base: "main" })).readiness).toMatchObject({
      mode: "stacked",
      baseHeadSha: parentHead,
    });
  } finally {
    await f.cleanup();
  }
});

test.each(["attempt-launch", "workspace"])("verified merge delivery waits for the %s guard", async (busyGuard) => {
  const f = await stackSubmissionFixture();
  const release = Promise.withResolvers<void>();
  try {
    const source = await f.commit("source.txt");
    await putAttempt(f.storage, {
      ...f.attempt,
      revisions: [
        {
          revision: 1,
          baseSha: f.base,
          headSha: source,
          changeRequestReportId: "merge-report",
          submittedAt: new Date().toISOString(),
          submittedBy: { type: "agent", id: "owner", displayName: "Owner" },
          reviews: [],
        },
      ],
    });
    const guard = busyGuard === "workspace" ? `attempt:${f.attempt.workspaceId}` : busyGuard;
    const busy = withWriteGuard(f.ctx, guard, () => release.promise);
    const event = {
      projectId: f.ctx.projectId,
      commitSha: f.base,
      sourceCommitSha: source,
      workspace: { id: f.attempt.workspaceId, anchors_json: [{ type: "ticket", id: "Child" }] } as never,
    };
    const delivered = Promise.resolve(gitMergedHook.run(f.ctx as never, event)).then(
      () => true,
      () => false,
    );
    try {
      expect(await Promise.race([delivered, Bun.sleep(0).then(() => "waiting")])).toBe("waiting");
      expect(await attemptEventsCollection(f.storage).list()).toEqual([]);
    } finally {
      release.resolve();
      await busy;
    }
    expect(await delivered).toBe(true);
    expect(await attemptEventsCollection(f.storage).list()).toContainEqual(
      expect.objectContaining({ type: "attempt_merged", commitSha: f.base, metadata: { headSha: source } }),
    );
  } finally {
    release.resolve();
    await f.cleanup();
  }
});

test("replaying an earlier merge records its exact revision without completing newer work", async () => {
  const f = await stackSubmissionFixture();
  try {
    const earlier = await f.commit("earlier.txt");
    const newer = await f.commit("newer.txt");
    const submitted = { type: "agent" as const, id: "owner", displayName: "Owner" };
    await putAttempt(f.storage, {
      ...f.attempt,
      revisions: [earlier, newer].map((headSha, index) => ({
        revision: index + 1,
        baseSha: f.base,
        headSha,
        changeRequestReportId: `report-${index + 1}`,
        submittedAt: new Date().toISOString(),
        submittedBy: submitted,
        reviews: [],
      })),
    });
    const ctx = {
      ...f.ctx,
      settings: {
        ...f.ctx.settings,
        all: async () => ({
          "workflow.statuses": {
            completedStatusIds: ["done"],
            blockedStatusIds: [],
            activeStatusIds: ["in-progress"],
            mergeTargetStatusId: "done",
          },
        }),
      },
    };
    const event = {
      projectId: ctx.projectId,
      commitSha: f.base,
      sourceCommitSha: earlier,
      workspace: { id: f.attempt.workspaceId, anchors_json: [{ type: "ticket", id: "Child" }] } as never,
    };

    await gitMergedHook.run(ctx as never, event);
    const original = await attemptEventsCollection(f.storage).list();
    await gitMergedHook.run(ctx as never, event);

    expect(original).toEqual([
      expect.objectContaining({
        type: "attempt_merged",
        revision: 1,
        commitSha: f.base,
        metadata: { headSha: earlier },
      }),
    ]);
    expect(await attemptEventsCollection(f.storage).list()).toEqual(original);
    expect((await ticketsCollection(ctx).get("Child"))?.statusId).toBe("in-progress");

    const newestMerge = { ...event, commitSha: newer, sourceCommitSha: newer };
    await gitMergedHook.run(ctx as never, newestMerge);
    const tickets = ticketsCollection(ctx);
    const done = (await tickets.get("Child"))!;
    expect(done.statusId).toBe("done");
    await tickets.put("Child", { ...done, statusId: "in-progress" });
    await gitMergedHook.run(ctx as never, newestMerge);
    expect((await tickets.get("Child"))?.statusId).toBe("in-progress");

    const interruptedMerge = { ...newestMerge, commitSha: earlier };
    const storage = {
      ...f.storage,
      collection(name: string) {
        const collection = f.storage.collection<Record<string, unknown>>(name);
        if (name !== MERGE_COMPLETION_RECEIPTS) return collection;
        return {
          ...collection,
          async put(id: string, value: Record<string, unknown>) {
            if (value.state === "applied") throw new Error("Receipt write interrupted");
            return collection.put(id, value);
          },
        };
      },
    };
    await expect(Promise.resolve(gitMergedHook.run({ ...ctx, storage } as never, interruptedMerge))).rejects.toThrow(
      "Receipt write interrupted",
    );
    const transitioned = (await tickets.get("Child"))!;
    expect(transitioned.statusId).toBe("done");
    await tickets.put("Child", { ...transitioned, statusId: "in-progress" });
    await expect(Promise.resolve(gitMergedHook.run(ctx as never, interruptedMerge))).rejects.toThrow("Reconcile");
    expect((await tickets.get("Child"))?.statusId).toBe("in-progress");
  } finally {
    await f.cleanup();
  }
});

test("leaves completion pending when an exact source is ambiguous, unsubmitted, or superseded", async () => {
  const f = await stackSubmissionFixture();
  try {
    const sourceCommitSha = await f.commit("change.txt");
    const revision = {
      revision: 1,
      baseSha: f.base,
      headSha: sourceCommitSha,
      changeRequestReportId: "report",
      submittedAt: new Date().toISOString(),
      submittedBy: { type: "agent" as const, id: "owner", displayName: "Owner" },
      reviews: [],
    };
    const event = {
      projectId: f.ctx.projectId,
      commitSha: f.base,
      sourceCommitSha,
      workspace: { id: f.attempt.workspaceId, anchors_json: [{ type: "ticket", id: "Child" }] } as never,
    };
    await putAttempt(f.storage, { ...f.attempt, revisions: [] });
    expect(
      await Promise.resolve(gitMergedHook.run(f.ctx as never, event)).catch((error: Error) => error.message),
    ).toMatch(/does not match a submitted attempt revision/);
    await putAttempt(f.storage, { ...f.attempt, revisions: [revision, { ...revision, revision: 2 }] });
    expect(
      await Promise.resolve(gitMergedHook.run(f.ctx as never, event)).catch((error: Error) => error.message),
    ).toMatch(/multiple submitted attempt revisions/);
    expect(await attemptEventsCollection(f.storage).list()).toEqual([]);

    await putAttempt(f.storage, { ...f.attempt, revisions: [revision] });
    await putAttempt(f.storage, { ...f.attempt, workspaceId: "alternative", revisions: [] });
    await gitMergedHook.run(f.ctx as never, event);
    expect((await ticketsCollection(f.ctx).get("Child"))?.statusId).toBe("in-progress");

    await attemptSelectionsCollection(f.storage).put(f.attempt.ticketId, {
      ticketId: f.attempt.ticketId,
      workspaceId: "replacement",
      selectedBy: revision.submittedBy,
      reviewRequestId: null,
      selectedAt: new Date().toISOString(),
    });
    await gitMergedHook.run(f.ctx as never, event);
    expect(await attemptEventsCollection(f.storage).list()).toEqual([
      expect.objectContaining({ type: "attempt_merged", metadata: { headSha: sourceCommitSha } }),
    ]);
    await attemptSelectionsCollection(f.storage).put(f.attempt.ticketId, {
      ticketId: f.attempt.ticketId,
      workspaceId: f.attempt.workspaceId,
      selectedBy: revision.submittedBy,
      reviewRequestId: null,
      selectedAt: new Date().toISOString(),
    });
    await gitMergedHook.run(f.ctx as never, event);
    expect((await ticketsCollection(f.ctx).get("Child"))?.statusId).toBe("in-progress");
  } finally {
    await f.cleanup();
  }
});

test("an exact merge of a manually linked worktree does not re-close its ticket on replay", async () => {
  const f = await stackSubmissionFixture();
  try {
    const event = {
      projectId: f.ctx.projectId,
      commitSha: f.base,
      sourceCommitSha: await f.commit("manual.txt"),
      workspace: { id: "manually-linked", anchors_json: [{ type: "ticket", id: "Child" }] } as never,
    };
    const temporaryFailure = {
      ...f.ctx,
      settings: {
        ...f.ctx.settings,
        get: async () => {
          throw new Error("Settings read interrupted");
        },
      },
    };
    await expect(Promise.resolve(gitMergedHook.run(temporaryFailure as never, event))).rejects.toThrow(
      "Settings read interrupted",
    );
    expect((await ticketsCollection(f.ctx).get("Child"))?.statusId).toBe("in-progress");
    await gitMergedHook.run(f.ctx as never, event);
    const tickets = ticketsCollection(f.ctx);
    const done = (await tickets.get("Child"))!;
    expect(done.statusId).toBe("done");
    await tickets.put("Child", { ...done, statusId: "in-progress" });
    await gitMergedHook.run(f.ctx as never, event);
    expect((await tickets.get("Child"))?.statusId).toBe("in-progress");
  } finally {
    await f.cleanup();
  }
});
