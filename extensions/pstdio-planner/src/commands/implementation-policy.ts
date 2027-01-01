import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { resolveReviewer, selectedReviewHarness } from "../data/review-harness";
import { readWorkflowStatuses } from "../data/workflow-statuses";

export const implementationPolicyCommand = defineCommand({
  id: "implementation-policy",
  title: l10n("commands.implementationPolicy.title", "Read ticket implementation policy"),
  cli: { examples: ["pst pstdio.planner implementation-policy"] },
  async run(ctx, _commandParams) {
    const settings = await ctx.settings.all();
    const reviewer = await resolveReviewer(ctx, settings)
      .then((reviewHarness) => ({ reviewHarness: reviewHarness ?? null }))
      .catch((error: unknown) => ({
        reviewHarness: selectedReviewHarness(settings),
        reviewHarnessError: error instanceof Error ? error.message : String(error),
      }));
    return {
      workflow: await readWorkflowStatuses(ctx),
      adversarialReview: settings["implementation.adversarialReview"],
      ...reviewer,
      openPr: settings["implementation.openPr"],
      defaultTargetBranch: (settings["implementation.defaultTargetBranch"] as string | undefined) || null,
    };
  },
});
