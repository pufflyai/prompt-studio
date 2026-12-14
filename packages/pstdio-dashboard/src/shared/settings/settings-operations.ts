import type { Settings, UpdateSettingsInput } from "@pstdio/sdk/api";
import { type FeatureFlags, updateSettingsInputSchema } from "pstdio-api-contracts";
import {
  classifyApiWrite,
  type OperationSourceCommand,
  operationSubject,
  type WorkbenchOperations,
} from "@/workbench/public/index";

interface SettingsOperationInput {
  operations: WorkbenchOperations;
  read(): Settings | undefined;
  accept(value: Settings): void;
  update(input: UpdateSettingsInput, signal: AbortSignal): Promise<Settings>;
  reload(signal: AbortSignal): Promise<Settings>;
}

const domain = "installation.settings";
const subject = operationSubject("settings", "global");

const collectPatches = (operations: ReturnType<WorkbenchOperations["getSnapshot"]>["pending"]) => {
  const patches: UpdateSettingsInput = {};
  const pending: UpdateSettingsInput = {};
  for (const operation of operations) {
    if (operation.domain !== domain || !operation.intent) continue;
    Object.assign(patches, operation.intent);
    if (!operation.checking && operation.status !== "unknown" && operation.status !== "unconfirmed") {
      Object.assign(pending, operation.intent);
    }
  }
  return { patches, pending };
};

export const createSettingsOperations = (input: SettingsOperationInput) => {
  const { operations } = input;
  let snapshot: ReturnType<WorkbenchOperations["getSnapshot"]> | undefined;
  let patches: UpdateSettingsInput = {};
  let pending: UpdateSettingsInput = {};
  let lastBase: Settings | undefined;
  let projected: Settings | undefined;

  const sync = () => {
    const latest = operations.getSnapshot();
    const base = input.read();
    if (snapshot === latest && base === lastBase) return;
    if (snapshot !== latest) {
      snapshot = latest;
      ({ patches, pending } = collectPatches(latest.pending));
    }
    lastBase = base;
    projected = base && (Object.keys(patches).length ? { ...base, ...patches } : base);
  };

  const submit = (value: UpdateSettingsInput, sourceCommand?: OperationSourceCommand) => {
    const patch = updateSettingsInputSchema.parse(value);
    return operations.submit({
      domain,
      subjects: [subject],
      title: "Change installation settings",
      sourceCommand,
      intent: patch,
      draft: patch,
      releaseOnDiscard: true,
      write: (signal) => input.update(patch, signal),
      async reconcile(_saved, signal) {
        const before = input.read();
        const result = await input.reload(signal);
        signal.throwIfAborted();
        // The live stream may have delivered a more recent settings snapshot during this request.
        if (before === input.read()) input.accept(result);
      },
      async check(signal) {
        const result = await input.reload(signal);
        const fields = Object.keys(patch) as (keyof UpdateSettingsInput)[];
        return fields.every((field) => Object.is(result[field], patch[field]))
          ? { status: "confirmed", result }
          : { status: "unknown" };
      },
      classify: classifyApiWrite,
    });
  };

  return {
    read() {
      sync();
      return projected;
    },
    pending() {
      sync();
      return pending;
    },
    subscribe: operations.subscribe,
    dismiss: operations.dismiss,
    check: operations.check,
    submit,
    async saveFlags(patch: Partial<FeatureFlags>) {
      const recovery = () =>
        operations.getSnapshot().recovery.filter((entry) => entry.domain === domain && !entry.retired);
      const previous = recovery();
      const blocked = previous.find((entry) => entry.canCheck);
      const fields = Object.keys(patch) as (keyof FeatureFlags)[];
      const draft = blocked?.draft as UpdateSettingsInput | undefined;
      const queued = operations
        .getSnapshot()
        .pending.some(
          (entry) =>
            entry.domain === domain &&
            entry.status === "queued" &&
            fields.some((field) => Object.hasOwn(entry.intent ?? {}, field)),
        );
      // A retry can verify the original save only if no later edit supersedes it.
      if (blocked && draft && !queued && fields.every((field) => patch[field] === draft[field])) {
        await operations.check(blocked.id);
        if (recovery().some((entry) => entry.id === blocked.id))
          throw new Error("Check or discard the unconfirmed settings change in the status bar before retrying.");
        const confirmed = input.read();
        if (fields.some((field) => confirmed?.[field] !== patch[field]))
          throw new Error("The saved flag changed. Retry to apply your choice again.");
        return;
      }
      // Queue the edit before a recovery check can release earlier writes.
      const operation = submit(patch);
      if (blocked) void operations.check(blocked.id);
      for (const entry of previous) {
        if (
          entry.status === "rejected" &&
          entry.draft &&
          Object.keys(entry.draft).every((key) => Object.hasOwn(patch, key))
        )
          operations.discard(entry.id);
      }
      await operation.result;
    },
  };
};
