import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { type AutoBuildMode, readAutoBuildMode } from "./auto-build-mode";

/**
 * Work rules without the Auto Build mode: no eligibility filter, no saved scope, no revision.
 * Callers narrow the work with next-tickets filters instead.
 */
export const plannerWorkMode = async (
  ctx: Pick<ExtensionContextBase, "storage" | "settings">,
): Promise<AutoBuildMode> => {
  const mode = await readAutoBuildMode(ctx);
  const configured = (await ctx.settings.all())["automation.requireMergedDependencies"];
  return {
    ...mode,
    revision: "",
    enabled: false,
    eligible: { conjunction: "and", rules: [] },
    requireMergedDependencies: typeof configured === "boolean" ? configured : mode.requireMergedDependencies,
  };
};
