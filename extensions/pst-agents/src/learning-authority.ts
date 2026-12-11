import type { CommandContext, ExtensionContextBase } from "@pstdio/sdk/extensions";

export type LearningOwnerContext = ExtensionContextBase & Pick<CommandContext, "invocation">;

/** Host-verified identity only. Revision knowledge, source labels and caller metadata are not owner consent. */
export function requireLearningOwner(ctx: LearningOwnerContext) {
  const authority = ctx.invocation.authority;
  if (authority?.version !== 1 || authority.projectId !== ctx.projectId || authority.subject?.kind !== "human")
    throw new Error("Only the project owner may change learning settings or decide memory proposals.");
}
