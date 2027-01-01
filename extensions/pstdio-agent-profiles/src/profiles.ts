import {
  contractRef,
  defineCommand,
  type ExtensionContextBase,
  type ExtensionHarnessInput,
  eventRef,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { z } from "zod";

export const changed = eventRef({ extensionId: "pstdio.agent-profiles", id: "changed" });
const choice = z.object({
  harnessId: z.string().trim().min(1),
  model: z.string().trim().min(1).optional(),
  params: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
});
const stored = choice.extend({
  appearance: z
    .object({
      icon: z.string().min(1).max(80),
      color: z.enum(["gray", "red", "orange", "yellow", "green", "teal", "blue", "cyan", "purple", "pink"]),
    })
    .optional(),
  instructions: z.string().trim().max(4000).optional(),
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  updatedAt: z.string(),
});
type Profile = z.infer<typeof stored>;
type Availability = { effectiveModel?: string; reason?: string; supportsTextGeneration: boolean };
type Checked = Profile & Availability & { effectiveParams?: ExtensionHarnessInput["params"] };
const read = async (ctx: ExtensionContextBase) =>
  stored
    .array()
    .max(50)
    .parse((await ctx.settings.get("profiles")) ?? []);
const check = async (
  ctx: ExtensionContextBase,
  choices: ExtensionHarnessInput[],
): Promise<(Availability & { params?: ExtensionHarnessInput["params"] })[]> => {
  if (!choices.length) return [];
  // Older previews of API 0.7 lack the live catalog check.
  const api = ctx.sessions as {
    checkHarnesses?: (
      inputs: ExtensionHarnessInput[],
    ) => Promise<(Availability & { params?: ExtensionHarnessInput["params"] })[]>;
  };
  if (!api.checkHarnesses)
    return choices.map(() => ({
      reason: "Update Prompt Studio to check agent profiles.",
      supportsTextGeneration: false,
    }));
  return api.checkHarnesses(choices.map((input) => choice.parse(input)));
};
export const listProfiles = async (ctx: ExtensionContextBase) => {
  const profiles = await read(ctx);
  const availability = await check(ctx, profiles);
  return {
    profiles: profiles.map((profile, i) => ({
      ...profile,
      effectiveModel: availability[i]?.effectiveModel,
      effectiveParams: availability[i]?.params,
      reason: availability[i]?.reason,
      supportsTextGeneration: availability[i]?.supportsTextGeneration ?? false,
    })),
  };
};
export const resolveProfile = async (ctx: ExtensionContextBase, { profileId }: { profileId: string }) => {
  const profile = (await read(ctx)).find((p) => p.id === profileId);
  if (!profile) return { status: "missing" as const };
  const harness = choice.parse(profile);
  const [availability] = await check(ctx, [harness]);
  if (!availability || availability.reason)
    throw new Error(`Profile “${profile.name}” is unavailable. ${availability?.reason ?? "Try again."}`);
  return {
    status: "ready" as const,
    profile: { ...profile, supportsTextGeneration: availability.supportsTextGeneration },
    harness: {
      ...harness,
      ...(profile.instructions && { instructions: profile.instructions }),
      params: availability.params ?? harness.params,
    },
  };
};
interface SaveInput {
  appearance?: unknown;
  instructions?: string;
  profileId?: string;
  name: string;
  harness: ExtensionHarnessInput;
  expected?: string;
}
// The settings guard is available alongside checkHarnesses on the candidate host.
const replaceProfiles = async (ctx: ExtensionContextBase, expectedValue: Profile[], next: Profile[]) => {
  const settings: { set(key: string, value: Profile[], options: { expectedValue: Profile[] }): Promise<void> } =
    ctx.settings;
  await settings.set("profiles", next, { expectedValue });
  await ctx.events.emit(changed, {});
};
export const saveProfile = async (ctx: ExtensionContextBase, input: SaveInput) => {
  const name = input.name.trim();
  if (!name || name.length > 80) throw new Error("Enter a name of 1 to 80 characters.");
  const harness = choice.parse(input.harness);
  const [availability] = await check(ctx, [harness]);
  if (!availability || availability.reason)
    throw new Error(`Profile “${name}” is unavailable. ${availability?.reason ?? "Try again."}`);
  const profiles = await read(ctx);
  const previous = profiles.find((p) => p.id === input.profileId);
  if (input.profileId && (!previous || (input.expected && input.expected !== previous.updatedAt)))
    throw new Error("This profile changed. Reopen it and try again.");
  if (profiles.some((p) => p.id !== input.profileId && p.name.toLowerCase() === name.toLowerCase()))
    throw new Error("Choose a different profile name.");
  if (!previous && profiles.length >= 50)
    throw new Error("Remove a profile before adding another. This device has 50 profiles.");
  const profile = stored.parse({
    id: previous?.id ?? crypto.randomUUID(),
    name,
    ...harness,
    ...(input.appearance !== undefined && { appearance: input.appearance }),
    ...(input.instructions?.trim() && { instructions: input.instructions.trim() }),
    updatedAt: new Date().toISOString(),
  });
  await replaceProfiles(
    ctx,
    profiles,
    previous ? profiles.map((p) => (p === previous ? profile : p)) : [...profiles, profile],
  );
  return profile;
};
export const removeProfile = async (
  ctx: ExtensionContextBase,
  { profileId, expected }: { profileId: string; expected?: string },
) => {
  const profiles = await read(ctx);
  const current = profiles.find((p) => p.id === profileId);
  if (!current || (expected && current.updatedAt !== expected))
    throw new Error("This profile changed. Reopen it and try again.");
  await replaceProfiles(
    ctx,
    profiles,
    profiles.filter((p) => p.id !== profileId),
  );
};
const contract = contractRef.forExtension({ publisher: "pstdio", name: "agent-profiles" });
const list = contract<Record<string, never>, { profiles: Checked[] }>("profiles.list.v1");
const resolve = contract<{ profileId: string }, Awaited<ReturnType<typeof resolveProfile>>>("profiles.resolve.v1");
const profileId = params.text({ required: true });
const expected = params.text();
export const listCommand = defineCommand({
  id: "list",
  title: l10n("list", "List agent profiles"),
  implements: [list],
  cli: true,
  run: listProfiles,
});
export const resolveCommand = defineCommand({
  id: "resolve",
  title: l10n("resolve", "Resolve agent profile"),
  implements: [resolve],
  cli: true,
  params: { profileId },
  run: resolveProfile,
});
export const fields = {
  name: params.text({
    required: true,
    label: l10n("name", "Name"),
    description: l10n("future", "Changes apply to future runs in every setting that uses this profile."),
  }),
  appearance: params.json({
    label: l10n("appearance", "Icon and color"),
    metadata: { presentation: "icon-color" },
    defaultValue: { icon: "bookmark", color: "blue" },
  }),
  harness: params.harness({
    required: true,
    metadata: { profileTemplate: true },
    label: l10n("model", "Harness and model"),
  }),
  instructions: params.longText({
    label: l10n("instructions", "Additional instructions"),
    description: l10n(
      "instructionsHint",
      "Added to the first prompt of new sessions and to text generation. Leave blank to use the original prompt.",
    ),
  }),
};
export const save = defineCommand({
  id: "save",
  title: l10n("save", "Save profile"),
  cli: true,
  mutating: true,
  params: { ...fields, profileId: params.text(), expected },
  run: saveProfile,
});
export const remove = defineCommand({
  id: "remove",
  title: l10n("remove", "Remove profile"),
  cli: true,
  mutating: true,
  params: { profileId, expected },
  run: removeProfile,
});
