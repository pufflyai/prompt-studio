import { viewDataEvents, workbenchCommands } from "@pstdio/sdk/extensions";

export type Flags = NonNullable<typeof workbenchCommands.readFeatureFlags.result>;

export const flagDefinitions: readonly {
  key: keyof Flags;
  name: readonly [string, string];
  description: readonly [string, string];
}[] = [
  {
    key: "notifications_enabled",
    name: ["flags.notifications", "Notifications"],
    description: ["flags.notificationsHint", "Show the inbox and its shortcut."],
  },
  {
    key: "machine_tokens_enabled",
    name: ["flags.tokens", "Machine tokens"],
    description: ["flags.tokensHint", "Manage tokens in project settings."],
  },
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
