import type { ExtensionHarnessInput } from "@pstdio/sdk/extensions";
import { type Choice, resolveChoice } from "../agent-profiles";

export const reviewHarnessSetting = "implementation.reviewHarness";
export const unselectedHarness: ExtensionHarnessInput = { harnessId: "" };

export const savedReviewHarness = (settings: Record<string, unknown>) =>
  (settings[reviewHarnessSetting] as Choice | undefined) ?? unselectedHarness;

// Without a selection, the host starts the session with the project's Runtime default.
export const selectedReviewHarness = (settings: Record<string, unknown>) => {
  const harness = savedReviewHarness(settings);
  return "profileId" in harness || harness.harnessId ? harness : undefined;
};

export const resolveReviewer = async (
  ctx: import("@pstdio/sdk/extensions").ExtensionContextBase,
  settings: Record<string, unknown>,
) => {
  const selected = selectedReviewHarness(settings);
  return selected ? resolveChoice(ctx, selected) : undefined;
};
