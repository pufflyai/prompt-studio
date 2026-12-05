import type { ExtensionHarnessInput } from "@pstdio/sdk/extensions";

export const reviewHarnessSetting = "implementation.reviewHarness";
export const unselectedHarness: ExtensionHarnessInput = { harnessId: "" };

export const savedReviewHarness = (settings: Record<string, unknown>) =>
  (settings[reviewHarnessSetting] as ExtensionHarnessInput | undefined) ?? unselectedHarness;

// Without a selection, the host starts the session with the project's Runtime default.
export const selectedReviewHarness = (settings: Record<string, unknown>) => {
  const harness = savedReviewHarness(settings);
  return harness.harnessId ? harness : undefined;
};
