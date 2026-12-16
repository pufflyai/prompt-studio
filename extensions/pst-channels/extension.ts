import { defineExtension, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { approveAlerts, destinationChoices, disableAlerts, routineChoices } from "./src/alert-setup";
import { inboundCommands } from "./src/bindings";
import { channelCommands } from "./src/commands";
import { configurationCommands, configurationPages, configurationViews } from "./src/configuration";
import { connectionCommands, connectionOpened, connectionSchedule } from "./src/connection";
import { grantCommands } from "./src/grant-commands";
import { inboxIndexes } from "./src/inbound-store";
import { channelSettings, settingsPanel } from "./src/settings";
import { channelIndexes } from "./src/store";
import { configureAlerts, queueAlert } from "./src/supervisor-alerts";
import { supervisorDestinations } from "./src/supervisor-destinations";
import { channelViews, openSlackTools, slackTools } from "./src/views";

export default defineExtension({
  commands: [
    openSlackTools,
    configureAlerts,
    routineChoices,
    destinationChoices,
    approveAlerts,
    disableAlerts,
    queueAlert,
    supervisorDestinations,
    ...Object.values(connectionCommands),
    ...Object.values(inboundCommands),
    ...Object.values(channelCommands),
    ...Object.values(configurationCommands),
    ...Object.values(grantCommands),
  ],
  hooks: [connectionOpened],
  schedules: [connectionSchedule],
  views: [channelSettings, ...channelViews, ...configurationViews],
  pages: [slackTools, ...configurationPages],
  settingsPanels: [settingsPanel],
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  storageIndexes: [...channelIndexes, ...inboxIndexes],
  skills: [
    defineSkill({
      id: "pst-channels",
      title: l10n("skills.channels", "Configure Slack channels"),
      source: packageAsset("./skills/pst-channels", import.meta.url),
    }),
  ],
});
