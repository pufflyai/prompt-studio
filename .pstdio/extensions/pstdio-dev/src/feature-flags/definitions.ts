import { viewDataEvents, workbenchCommands } from "@pstdio/sdk/extensions";

type HostFlags = NonNullable<typeof workbenchCommands.readFeatureFlags.result>;
export type Flags = Pick<HostFlags, "teams_enabled" | "managed_extensions_enabled">;

export const flagDefinitions: readonly {
  key: keyof Flags;
  name: readonly [string, string];
  description: readonly [string, string];
}[] = [
  {
    key: "teams_enabled",
    name: ["flags.teams", "Teams"],
    description: ["flags.teamsHint", "Show team accounts in Projects and team settings in the Cloud extension."],
  },
  {
    key: "managed_extensions_enabled",
    name: ["flags.managedExtensions", "Managed Extensions"],
    description: ["flags.managedExtensionsHint", "Show extension policies in Teams when Teams is enabled."],
  },
];

export const hasFeatureFlags = Boolean(
  flagDefinitions.length &&
    workbenchCommands.readFeatureFlags &&
    workbenchCommands.updateFeatureFlags &&
    viewDataEvents.featureFlagsChanged,
);
