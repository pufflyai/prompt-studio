import { viewDataEvents, workbenchCommands } from "@pstdio/sdk/extensions";

type HostFlags = NonNullable<typeof workbenchCommands.readFeatureFlags.result>;
// TODO(SDK): drop the extension once the released SDK types `sessions_widget_enabled`. Older hosts omit it.
export type Flags = Pick<HostFlags, "teams_enabled" | "managed_extensions_enabled"> & {
  sessions_widget_enabled?: boolean;
};

export const flagDefinitions: readonly {
  key: keyof Flags;
  name: readonly [string, string];
  description: readonly [string, string];
}[] = [
  {
    key: "teams_enabled",
    name: ["flags.teams", "Teams"],
    description: [
      "flags.teamsHint",
      "Sign in and share projects from the Cloud item in the status bar. Group Projects by team.",
    ],
  },
  {
    key: "managed_extensions_enabled",
    name: ["flags.managedExtensions", "Managed Extensions"],
    description: ["flags.managedExtensionsHint", "Show extension policies in Teams when Teams is enabled."],
  },
  {
    key: "sessions_widget_enabled",
    name: ["flags.sessionsWidget", "Sessions widget"],
    description: [
      "flags.sessionsWidgetHint",
      "Show Sessions in the status bar beside the Sessions page. G S opens it.",
    ],
  },
];

export const hasFeatureFlags = Boolean(
  flagDefinitions.length &&
    workbenchCommands.readFeatureFlags &&
    workbenchCommands.updateFeatureFlags &&
    viewDataEvents.featureFlagsChanged,
);
