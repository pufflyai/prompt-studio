import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { detectHarnesses } from "./detect-harnesses";
import { createSetupState } from "./state";
import { onboardingPacks, updateOnboardingSchema } from "./types";

const state = createSetupState();
export const commands = {
  preferences: defineCommand({
    id: "preferences",
    title: l10n("commands.preferences", "Read onboarding preferences"),
    cli: true,
    run: (ctx) => state.read(ctx),
  }),
  read: defineCommand({
    id: "read",
    cli: true,
    title: l10n("commands.read", "Read onboarding choices"),
    run: async (ctx) => {
      if (!ctx.extensions) throw new Error("This host does not support extension management.");
      const home = await ctx.workspaces.getDefault();
      const detectionPending = home?.initializing === true;
      const [saved, detectedHarnesses, inventory] = await Promise.all([
        state.read(ctx),
        detectionPending ? [] : detectHarnesses(ctx.process),
        ctx.extensions.list({ registryOrigins: true }),
      ]);
      return {
        info: {
          state: saved,
          detectedHarnesses,
          installedExtensions: [...new Set(inventory.extensions.map((entry) => entry.extensionId))],
          platform: process.platform,
          packs: Object.fromEntries(
            Object.entries(onboardingPacks).map(([area, id]) => {
              const entry = inventory.marketplace.find((entry) => entry.extensionId === id);
              const members = entry && "extensionPack" in entry ? entry.extensionPack : [];
              return [area, Array.isArray(members) ? members.filter((id): id is string => typeof id === "string") : []];
            }),
          ) as { coding: string[]; planning: string[] },
        },
        inventory,
        detectionPending,
      };
    },
  }),
  update: defineCommand({
    id: "update",
    cli: true,
    title: l10n("commands.update", "Save onboarding choices"),
    mutating: true,
    params: { request: params.json({ required: true }) },
    run: (ctx, input) => state.update(ctx, updateOnboardingSchema.parse(input.request)),
  }),
};
