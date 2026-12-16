import { defineExtension, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { approveAlerts, destinationChoices, disableAlerts, routineChoices } from "./src/alert-setup";
import { inboundCommands } from "./src/bindings";
import { channelCommands } from "./src/commands";
import { connectionCommands, connectionOpened, connectionSchedule } from "./src/connection";
import { grantCommands } from "./src/grant-commands";
import { inboxIndexes } from "./src/inbound-store";
import { conversations, grants } from "./src/inspect";
import { channelSettings, channelsSection, settingsPanel } from "./src/settings";
import { channelIndexes } from "./src/store";
import { configureAlerts, queueAlert } from "./src/supervisor-alerts";
import { supervisorDestinations } from "./src/supervisor-destinations";

import { removeSource, saveSource, targetOptions } from "./src/target-options";
export default defineExtension({
  commands: [
    saveSource,
    removeSource,
    targetOptions,
    conversations,
    grants,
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
    ...Object.values(grantCommands),
  ],
  hooks: [connectionOpened],
  schedules: [connectionSchedule],
  views: [channelSettings],
  settingsSections: [channelsSection],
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
