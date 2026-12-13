export const maxInProgressSetting = "automation.maxInProgress";
export const defaultMaxInProgress = 8;

export const isValidMaxInProgress = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const resolveMaxInProgress = (value: unknown) => (isValidMaxInProgress(value) ? value : defaultMaxInProgress);
