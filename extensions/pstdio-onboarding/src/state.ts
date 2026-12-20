import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { z } from "zod";
import {
  type OnboardingState,
  onboardingExtensions,
  onboardingPacks,
  onboardingStateSchema,
  type UpdateOnboarding,
} from "./types";

const initial = { completed: false, hidden: false, harnesses: null, workAreas: null } satisfies OnboardingState;
const progressSchema = onboardingStateSchema.omit({ hidden: true, completed: true }).extend({
  status: z.enum(["started", "skipped", "completed"]),
});

const progress = async (ctx: ExtensionContextBase) => {
  const page = await ctx.storage.records.query({
    kind: "setup",
    where: { id: projectRecordId(ctx.projectId, "setup") },
    limit: 1,
  });
  const record = page.rows[0];
  return { saved: record ? progressSchema.parse(record.value) : undefined, observed: page.at };
};

const applyChoices = async (ctx: ExtensionContextBase, current: OnboardingState, request: UpdateOnboarding) => {
  let state = current;
  let names: string[] | undefined;
  if (request.step === "harnesses") {
    const harnesses = [...new Set(request.harnesses)];
    state = { ...current, completed: false, harnesses };
    names = harnesses.map((id) => `harness-${id}`);
  } else if (request.step === "complete") {
    const workAreas = [...new Set(request.workAreas)];
    state = { ...current, completed: true, workAreas };
    names = workAreas.length ? workAreas.map((area) => onboardingPacks[area]) : onboardingExtensions(workAreas);
  } else if (request.step === "skip") state = { ...current, completed: true };
  if (names) {
    if (!ctx.extensions) throw new Error("This host does not support extension installation.");
    await ctx.extensions.install(names);
  }
  return state;
};

export const createSetupState = () => {
  const status = async (ctx: ExtensionContextBase) => (await progress(ctx)).saved?.status ?? "new";
  const load = async (ctx: ExtensionContextBase) => {
    const { saved, observed } = await progress(ctx);
    const current = onboardingStateSchema.parse({
      ...(saved ?? initial),
      completed: saved?.status === "completed" || saved?.status === "skipped",
      hidden: (await ctx.settings.get("hidden")) ?? false,
    });
    return { current, observed, started: !!saved, resumeWork: saved?.status === "started" && saved.harnesses !== null };
  };
  const read = async (ctx: ExtensionContextBase) => (await load(ctx)).current;
  let pending: Promise<unknown> = Promise.resolve();
  const update = (ctx: ExtensionContextBase, request: UpdateOnboarding) => {
    const operation = pending.then(async () => {
      const { current, started, observed } = await load(ctx);
      if (request.step === "start" && started) return current;
      if (request.step === "visibility") {
        await ctx.settings.set("hidden", request.hidden);
        return { ...current, hidden: request.hidden };
      }
      const state = await applyChoices(ctx, current, request);
      const { records } = ctx.storage;
      let result = "started";
      if (request.step === "complete") result = "completed";
      if (request.step === "skip") result = "skipped";
      const outcome = await records.commit({
        operationId: records.ids.create(),
        conditional: true,
        observed,
        edits: [
          {
            kind: "setup",
            id: projectRecordId(ctx.projectId, "setup"),
            replace: { status: result, harnesses: state.harnesses, workAreas: state.workAreas },
          },
        ],
      });
      if (outcome.state === "refused") {
        if (request.step === "start") return read(ctx);
        throw new Error("Onboarding choices changed. Review them and try again.");
      }
      return state;
    });
    pending = operation.catch(() => {});
    return operation;
  };
  return { read, load, update, status };
};
