import { expect, test } from "bun:test";
import type { ChatDraft } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { harnessConfirmationId } from "./harness-confirmation";
import { nativeAction } from "./native-actions";
import { nativePresentation } from "./native-presentation";
import { nativeSubmissionIndex } from "./native-submission";

const confirmation = (id: string, revision: string) => ({
  id,
  label: id,
  description: "",
  state: "ready",
  actions: [{ id: "accept", label: "Accept" }],
  confirmation: { id: revision, actionId: "accept", title: "Review" },
});

test("each native refresh supplies every pending revision while actions dismiss only the visible decision", async () => {
  const plan = confirmation("plan", "revision-1");
  const goal = confirmation("goal", "revision-1");
  const state = { harnessId: "agent", commands: [], modes: [plan, goal], slashCommands: true };
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [nativeSubmissionIndex] }),
    params: {},
    overrides: { sessions: { getHarnessCommands: async () => state } },
  });
  const presentation = () => nativePresentation(ctx, "s", state, "agent");
  const planId = harnessConfirmationId("s", plan);
  const goalId = harnessConfirmationId("s", goal);
  expect((await presentation()).decisions?.map((decision) => decision.id)).toEqual([planId, goalId]);
  const values = { harness: { harnessId: "agent" } };
  for (const [mode, actionId] of [
    [plan, "skip"],
    [goal, "continue"],
  ] as const) {
    expect(
      await nativeAction(ctx, "s", {
        type: "decision",
        id: harnessConfirmationId("s", mode),
        actionId,
        values,
        modeSnapshot: mode,
      }),
    ).toMatchObject({ snapshot: { decision: null } });
    expect((await presentation()).decisions?.map((decision) => decision.id)).toEqual([planId, goalId]);
  }
  expect(await nativeAction(ctx, "s", { type: "confirmation", modeId: "goal", values })).toMatchObject({
    snapshot: { decision: { id: goalId, modeSnapshot: goal } },
  });
  state.modes = [confirmation("plan", "revision-2"), goal];
  expect((await presentation()).decisions?.map((decision) => decision.id)).toEqual([
    harnessConfirmationId("s", state.modes[0]!),
    goalId,
  ]);
});

test("accepted native command failure stays visible across refresh", async () => {
  const { saveNativeSubmission } = await import("./native-submission");
  const ctx = makeCommandContext({ storage: createMemoryStorage({ indexes: [nativeSubmissionIndex] }), params: {} });
  const draft = { text: "/fail", attachments: [], values: { harness: { harnessId: "agent" } } };
  await saveNativeSubmission(ctx, "s", { draft, operation: { kind: "command", text: "/fail" } }, "old", true);
  const session = { status: "failed", lastRequestStarted: "new" };
  const read = () => nativePresentation(ctx, "s", undefined, "agent", undefined, session);
  expect((await read()).notice).toContain("Native command /fail failed");
  expect((await read()).notice).toContain("Native command /fail failed");
  expect(
    (await nativePresentation(ctx, "s", undefined, "agent", undefined, { ...session, status: "completed" })).notice,
  ).toBe("");
});

test("a later ordinary failure cannot revive an earlier native command error", async () => {
  const { saveNativeSubmission } = await import("./native-submission");
  const ctx = makeCommandContext({ storage: createMemoryStorage({ indexes: [nativeSubmissionIndex] }), params: {} });
  const draft = { text: "/fail", attachments: [], values: {} };
  await saveNativeSubmission(ctx, "s", { draft, operation: { kind: "command", text: "/fail" } }, "before", true);
  expect(
    (
      await nativePresentation(ctx, "s", undefined, "agent", undefined, {
        status: "failed",
        lastRequestStarted: "native",
      })
    ).notice,
  ).toContain("/fail");
  expect(
    (
      await nativePresentation(ctx, "s", undefined, "agent", undefined, {
        status: "completed",
        lastRequestStarted: "ordinary",
      })
    ).notice,
  ).toBe("");
  expect(
    (
      await nativePresentation(ctx, "s", undefined, "agent", undefined, {
        status: "failed",
        lastRequestStarted: "later",
      })
    ).notice,
  ).toBe("");
});

test("a hidden native command is deleted once the session moves past it; a failed one returns its command once", async () => {
  const { saveNativeSubmission, updateNativeSubmission, confirmNativeInputs, readNativeSubmissions } = await import(
    "./native-submission"
  );
  const ctx = makeCommandContext({ storage: createMemoryStorage({ indexes: [nativeSubmissionIndex] }), params: {} });
  const returned: ChatDraft[] = [];
  const returnInput = async (draft: ChatDraft) => Boolean(returned.push(draft));
  const draft = { text: "/goal Ship", attachments: [], values: {} };
  const hidden = await saveNativeSubmission(
    ctx,
    "s",
    { draft, operation: { kind: "command", text: "/goal Ship" } },
    "a",
    true,
  );
  await updateNativeSubmission(ctx, hidden, { hidden: true });
  await confirmNativeInputs(ctx, "s", { status: "in_progress", lastRequestStarted: "b" }, returnInput);
  expect(await readNativeSubmissions(ctx, "s")).toHaveLength(1);
  await confirmNativeInputs(ctx, "s", { status: "completed", lastRequestStarted: "b" }, returnInput);
  expect(await readNativeSubmissions(ctx, "s")).toHaveLength(0);
  expect(returned).toEqual([]);

  // A tagged command keeps only its objective in the composer text; the command name is in the operation.
  const tagged = { text: "Ship", attachments: [], values: { intent: "goal" } };
  await saveNativeSubmission(
    ctx,
    "s",
    { draft: tagged, operation: { kind: "command", text: "/goal Ship" } },
    "b",
    true,
    "c",
    "owner",
  );
  const failed = { status: "failed", lastRequestStarted: "c" };
  await confirmNativeInputs(ctx, "s", failed, async () => false, "owner");
  expect((await readNativeSubmissions(ctx, "s"))[0]?.value.state).toBe("pending");
  await confirmNativeInputs(ctx, "s", failed, returnInput, "owner");
  await confirmNativeInputs(ctx, "s", failed, returnInput, "owner");
  expect(returned).toEqual([{ text: "/goal Ship", attachments: [], values: {} }]);
  expect((await nativePresentation(ctx, "s", undefined, "agent", undefined, failed)).notice).toContain("failed");
});

test("a later failed request cannot return an earlier native command to the composer", async () => {
  const { saveNativeSubmission, confirmNativeInputs, readNativeSubmissions } = await import("./native-submission");
  const ctx = makeCommandContext({ storage: createMemoryStorage({ indexes: [nativeSubmissionIndex] }), params: {} });
  const draft = { text: "/goal Ship", attachments: [], values: {} };
  await saveNativeSubmission(
    ctx,
    "s",
    { draft, operation: { kind: "command", text: "/goal Ship" } },
    "before",
    true,
    "native",
  );
  const returned: ChatDraft[] = [];
  await confirmNativeInputs(ctx, "s", { status: "failed", lastRequestStarted: "ordinary" }, async (input) => {
    returned.push(input);
    return true;
  });
  expect(returned).toEqual([]);
  expect((await readNativeSubmissions(ctx, "s"))[0]?.value.state).toBe("confirmed");
});
