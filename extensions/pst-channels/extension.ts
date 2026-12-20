import { defineExtension, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { inboundCommands } from "./src/bindings";
import { channelCommands } from "./src/commands";
import { connectionCommands, connectionOpened, connectionSchedule } from "./src/connection";
import { cancelConnectionEdit, editConnection } from "./src/connection-edit";
import { inboxIndexes } from "./src/inbound-store";
import { conversations } from "./src/inspect";
import { receive } from "./src/provider-intake";
import { connectProvider, providerSource } from "./src/provider-sources";
import { permit } from "./src/provider-worker";
import { channelsSection, settingsApply, settingsQuery } from "./src/settings";
import { channelIndexes } from "./src/store";
import { queueAlert } from "./src/supervisor-alerts";

import { removeSource, saveSource, targetOptions } from "./src/target-options";
export default defineExtension({
  commands: [
    settingsQuery,
    settingsApply,
    receive,
    permit,
    connectProvider,
    providerSource,
    saveSource,
    removeSource,
    targetOptions,
    conversations,
    queueAlert,
    editConnection,
    cancelConnectionEdit,
    ...Object.values(connectionCommands),
    ...Object.values(inboundCommands),
    ...Object.values(channelCommands),
  ],
  hooks: [connectionOpened],
  schedules: [connectionSchedule],

  settingsSections: [channelsSection],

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
