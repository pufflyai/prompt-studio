import { contractRef, type ExtensionContextBase, type ExtensionHarnessInput } from "@pstdio/sdk/extensions";

type Named = { profileId: string };
export type Choice = Named | ExtensionHarnessInput;
type Profile = ExtensionHarnessInput & { id: string; name: string; reason?: string; supportsTextGeneration: boolean };
type Result = { status: "missing" } | { status: "ready"; profile: Profile; harness: ExtensionHarnessInput };
const contract = contractRef.forExtension({ publisher: "pstdio", name: "agent-profiles" });
const resolve = contract<Named, Result>("profiles.resolve.v1");
const unavailable = "Agent profiles unavailable. Enable Agent profiles or choose a model directly.";

export const resolveChoice = async (ctx: ExtensionContextBase, choice: Choice) => {
  if (!("profileId" in choice)) return choice;
  const providers = await Promise.resolve()
    .then(() => ctx.commands.discover(resolve))
    .catch(() => []);
  if (providers.length !== 1 || providers[0]?.command.extensionId !== resolve.extensionId) throw new Error(unavailable);
  const result = await ctx.commands.execute(providers[0].command, { params: choice });
  if (!result.ok) throw new Error(result.reason);
  if (result.value?.status !== "ready" || !result.value.harness?.harnessId)
    throw new Error(`Agent profile “${choice.profileId}” is missing on this device. Choose another profile.`);
  if (!result.value.profile.supportsTextGeneration)
    throw new Error(`Profile “${result.value.profile.name}” cannot generate text.`);
  return result.value.harness;
};
