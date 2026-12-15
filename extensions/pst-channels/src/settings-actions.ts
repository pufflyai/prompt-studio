import { l10n, type ViewToolbarAction } from "@pstdio/sdk/extensions";
import { bindingParams, inboundAppParams, inboundCommands } from "./bindings";
import { channelCommands, destinationParams, resolveParams } from "./commands";
import { grantCommands, issueGrantParams } from "./grant-commands";
import { alertParams, configureAlerts } from "./supervisor-alerts";

// Keep credentials in the host form. These actions run as separate commands
// so the workbench still confirms the exact audience and authority.
export const settingsActions = [
  {
    id: "inbound",
    label: l10n("settings.socket", "Socket Mode"),
    command: inboundCommands.configureInbound.ref,
    input: inboundAppParams,
  },
  {
    id: "replies",
    label: l10n("settings.replies", "Thread replies"),
    command: inboundCommands.configureBinding.ref,
    input: bindingParams,
  },
  {
    id: "alerts",
    label: l10n("settings.alerts", "Supervisor alerts"),
    command: configureAlerts.ref,
    input: alertParams,
  },
  {
    id: "disable",
    label: l10n("settings.disableReplies", "Disable thread replies"),
    command: inboundCommands.disableBinding.ref,
    input: inboundCommands.disableBinding.params,
    presentation: "secondary" as const,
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
