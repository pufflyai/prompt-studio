import { expect, test } from "bun:test";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { learningDispatch } from "./learning-automation";
import { configureLearning, learningIndex, readPolicy, reviewKey, reviewSchema } from "./learning-storage";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { routineFixture } from "./routine.test-fixture";
import { refreshRun, wakeAgent } from "./runs";
import { agentKey, identityKey, memoryKey, saveRecords, stageMarkdown } from "./storage";

async function fixture() {
  const f = await routineFixture();
  f.ctx.invocation = {
    authority: {
      version: 1,
      projectId: f.ctx.projectId,
      deviceId: f.agent.deviceId,
      subject: { kind: "human", principalId: "fixture-owner" },
    },
  };
  await f.ctx.storage.records.defineIndexes([agentIndex, memoryIndex, runIndex, learningIndex]);
  const target = {
    contractVersion: 1 as const,
    id: "qualified-v1:retention",
    label: "Inert retention review",
    harness: { harnessId: "review-only", model: "exact-review-model" },
  };
  const cancelled: string[] = [];
  const enqueued: string[] = [];
  const noInference = async () => {
    throw new Error("No native inference in this fixture");
  };
  f.ctx.sessions.restricted = {
    qualifiedTarget: async () => target,
    qualifiedTargets: async () => ({ items: [target], nextCursor: null }),
    capability: async () => ({ contractVersion: 1, supported: true }),
    source: noInference,
    submit: noInference,
    get: async () => null,
    output: async () => null,
    cancel: async ({ key }) => {
      cancelled.push(key);
    },
  };
  await configureLearning(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: "off",
    enabled: true,
    maxReviewsPerDay: 10,
    reviewHarnessId: target.harness.harnessId,
    reviewTargetId: target.id,
  });
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async (input) => {
    const receipt = await submit(input);
    receipt.status = "completed";
    receipt.exitCause = "completed";
    return receipt;
  };
  const run = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "catch-up", prompt: "Inert local task" });
  f.ctx.commands.execute = (async () => ({
    ok: true,
    status: "success",
    value: await refreshRun(f.ctx, run.id),
  })) as typeof f.ctx.commands.execute;
  f.ctx.automation.enqueue = async ({ input }) => {
    enqueued.push(String(input?.params?.proposalId));
    return {} as never;
  };
  const foreign = await seedLegacyAgent(f.ctx, f.agent, {
    id: "legacy-foreign",
    name: "Preserved foreign profile",
    identity: "Foreign approved instructions",
    deviceId: "other-device",
  });
  return { ...f, foreign, run, cancelled, enqueued };
}

for (const kind of ["pending", "admitting", "terminal", "snapshot"] as const)
  test(`retention isolates foreign legacy ${kind} while local collection and source catch-up continue`, async () => {
    const f = await fixture();
    const storage = f.ctx.storage;
    const ids: string[] = [];
    const age = {
      admitting: 11 * 60000,
      terminal: 100 * 86400000,
      pending: 31 * 86400000,
      snapshot: 31 * 86400000,
    }[kind];
    // Foreign records can fill a whole page; ownership must constrain selection.
    const owners = [
      [f.agent, "local"],
      ...Array.from({ length: 51 }, (_, index) => [f.foreign, `foreign-${index}`] as const),
    ] as const;
    for (const [owner, label] of owners) {
      const id = `${label}-${kind}`;
      const createdAt = new Date(Date.now() - age).toISOString();
      const recordId = storage.records.id(kind === "snapshot" ? memoryKey(id) : reviewKey(id));
      ids.push(recordId);
      if (kind === "snapshot") {
        const markdown = `${label} unapproved memory`;
        await saveRecords(storage, [
          {
            recordId,
            replace: {
              agentId: owner.id,
              revision: id,
              createdAt,
              pendingLearning: true,
              used: markdown.length,
              previousRevision: owner.memoryRevision,
              entries: [{ entryId: id, provenance: [{ kind: "user-authored" }], length: markdown.length }],
            },
            asset: await stageMarkdown(storage, markdown),
          },
        ]);
      } else {
        const review = reviewSchema.parse({
          id,
          agentId: owner.id,
          revision: "saved-review",
          policyRevision: "saved-policy",
          createdAt,
          sourceRunId: "saved-run",
          sourceSessionId: "saved-session",
          sourceRequestId: "saved-request",
          deviceId: owner.deviceId,
          configRevision: owner.configRevision,
          identityRevision: owner.identityRevision,
          memoryRevision: owner.memoryRevision,
          sourceMemoryRevision: owner.memoryRevision,
          mode: "automatic",
          key: "terminal",
          state: kind === "terminal" ? "applied" : kind,
        });
        await saveRecords(storage, [{ recordId, replace: review }]);
      }
    }
    const foreignPolicyId = storage.records.id(`learning-policy:${f.foreign.id}`);
    await saveRecords(storage, [
      {
        recordId: foreignPolicyId,
        replace: {
          agentId: f.foreign.id,
          revision: "foreign-consent",
          enabled: true,
          maxReviewsPerDay: 3,
          day: "2020-01-01",
          used: 2,
        },
      },
    ]);
    const foreignRecordIds = [
      ...ids.slice(1),
      foreignPolicyId,
      storage.records.id(agentKey(f.foreign.id)),
      storage.records.id(identityKey(f.foreign.identityRevision)),
      storage.records.id(memoryKey(f.foreign.memoryRevision)),
    ];
    const before = await Promise.all(foreignRecordIds.map((id) => storage.records.read(id)));

    await learningDispatch.run(f.ctx, {});

    expect(await Promise.all(foreignRecordIds.map((id) => storage.records.read(id)))).toEqual(before);
    expect(f.cancelled.filter((key) => key.startsWith("learning:foreign-"))).toEqual([]);
    const local = await storage.records.read(ids[0]!);
    if (kind === "pending" || kind === "admitting")
      expect(local.value).toMatchObject({ state: kind === "pending" ? "expired" : "cancelled" });
    else expect(local.deleted).toBe(true);
    const caughtUp = await storage.records.query({
      index: learningIndex.name,
      where: {
        all: [
          { field: "agentId", op: "eq", value: f.agent.id },
          { field: "state", op: "eq", value: "queued" },
        ],
      },
      fields: ["id"],
    });
    expect(caughtUp.records).toHaveLength(1);
    expect(f.enqueued).toContain(String(caughtUp.records[0]!.fields.id));
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(1);
  });
