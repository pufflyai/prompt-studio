import {
  contractRef,
  type ExtensionContextBase,
  type ExtensionHarnessInput,
  type SelectionControl,
} from "@pstdio/sdk/extensions";

type Named = { profileId: string };
export type Choice = Named | ExtensionHarnessInput;
type Profile = ExtensionHarnessInput & { id: string; name: string; reason?: string; supportsTextGeneration: boolean };
type Result = { status: "missing" } | { status: "ready"; profile: Profile; harness: ExtensionHarnessInput };
const contract = contractRef.forExtension({ publisher: "pstdio", name: "agent-profiles" });
const list = contract<Record<string, never>, { profiles: Profile[] }>("profiles.list.v1");
const resolve = contract<Named, Result>("profiles.resolve.v1");
const unavailable = "Agent profiles unavailable. Enable Agent profiles or choose a custom harness and model.";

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

const unavailableReason = (p: Profile) =>
  p.reason ?? (!p.supportsTextGeneration ? "This harness cannot suggest replies." : undefined);

export const profileControl = async (ctx: ExtensionContextBase, choice: Choice) => {
  const id = "profileId" in choice ? choice.profileId : "custom";
  const providers = await Promise.resolve()
    .then(() => ctx.commands.discover(list))
    .catch(() => []);
  const provider =
    providers.length === 1 && providers[0]?.command.extensionId === list.extensionId ? providers[0] : undefined;
  const result = provider && (await ctx.commands.execute(provider.command, { params: {} }));
  const profiles = result?.ok ? result.value.profiles : [];
  if (!provider && id === "custom") return;
  const options: SelectionControl["options"] = [{ id: "custom", name: "Custom harness and model" }];
  let description = profiles.length
    ? "Choose a saved profile or use the custom model below."
    : "Create a profile in Settings → Agent profiles.";
  for (const p of profiles) {
    const reason = unavailableReason(p);
    const summary = [p.name, p.harnessId.split(".").at(-1), p.model ?? "Default model"].join(" · ");
    options.push({ id: p.id, name: summary, disabled: !!reason, description: reason });
    if (p.id === id)
      description = reason ? `${p.name} is unavailable. ${reason}` : "Changes to this profile apply to future runs.";
  }
  if (!options.some((o) => o.id === id)) {
    options.push({ id, name: "Missing profile", disabled: true });
    description = result?.ok ? "This profile is missing on this device. Choose another profile." : unavailable;
  }
  return {
    id: "profileId",
    name: "Agent profile",
    type: "selection",
    options,
    defaultValue: id,
    description,
  } satisfies SelectionControl;
};
