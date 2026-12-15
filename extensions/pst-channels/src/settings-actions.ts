import { l10n, type ViewToolbarAction } from "@pstdio/sdk/extensions";
import { channelCommands, destinationParams, resolveParams } from "./commands";
import { grantCommands, issueGrantParams } from "./grant-commands";
import { alertParams, configureAlerts } from "./supervisor-alerts";
import { chooseTarget } from "./target-options";

// Keep credentials in the host form. These actions run as separate commands
// so the workbench still confirms the exact audience and authority.
export const settingsActions = [
  {
    id: "target",
    label: chooseTarget.title,
    command: chooseTarget.ref,
    input: chooseTarget.params,
  },
  {
    presentation: "secondary" as const,
    id: "alerts",
    label: l10n("settings.alerts", "Supervisor alerts"),
    command: configureAlerts.ref,
    input: alertParams,
  },
  {
    id: "add",
    label: channelCommands.createDestination.title,
    command: channelCommands.createDestination.ref,
    input: destinationParams,
    presentation: "secondary" as const,
  },
  {
    id: "edit",
    label: channelCommands.editDestination.title,
    command: channelCommands.editDestination.ref,
    input: channelCommands.editDestination.params,
    presentation: "secondary" as const,
  },
  {
    id: "issue",
    label: grantCommands.issueGrant.title,
    command: grantCommands.issueGrant.ref,
    input: issueGrantParams,
    presentation: "secondary" as const,
  },
  {
    id: "revoke",
    label: grantCommands.revokeGrant.title,
    command: grantCommands.revokeGrant.ref,
    input: grantCommands.revokeGrant.params,
    presentation: "secondary" as const,
  },
  {
    id: "resolve",
    label: channelCommands.resolve.title,
    command: channelCommands.resolve.ref,
    input: resolveParams,
    presentation: "secondary" as const,
  },
] satisfies ViewToolbarAction[];
