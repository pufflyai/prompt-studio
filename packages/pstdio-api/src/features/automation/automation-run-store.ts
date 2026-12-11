import type { createAutomationDBService } from "pstdio-db";

type DurableAutomationStorage = ReturnType<typeof createAutomationDBService>;
type RunMethod =
  | "claimQueuedRun"
  | "countRecentRuns"
  | "createRun"
  | "getRun"
  | "getRunById"
  | "getRunByIdempotency"
  | "listRunEvents"
  | "listQueuedRuns"
  | "listActiveProjectRuns"
  | "pruneTerminalRuns"
  | "recoverInterruptedRuns"
  | "transitionRun"
  | "getExtensionRun"
  | "listExtensionRuns";

export type AutomationRunStorage = {
  [K in RunMethod]: (
    ...args: Parameters<DurableAutomationStorage[K]>
  ) => PromiseLike<Awaited<ReturnType<DurableAutomationStorage[K]>>>;
};
export type AutomationStorage = Omit<DurableAutomationStorage, RunMethod> & AutomationRunStorage;
export type AutomationRunRow = NonNullable<Awaited<ReturnType<AutomationStorage["getRunById"]>>>;

export type AutomationTokenStorage = Omit<AutomationStorage, RunMethod>;
