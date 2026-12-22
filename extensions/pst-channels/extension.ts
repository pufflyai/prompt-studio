import { defineExtension, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { inboundCommands } from "./src/bindings";
import { channelStorage } from "./src/channel-model";
import { channelCommands } from "./src/commands";
import { connectionCommands, connectionOpened, connectionSchedule } from "./src/connection";
import { cancelConnectionEdit, editConnection } from "./src/connection-edit";
import { conversations } from "./src/inspect";
import { post } from "./src/post";
import { receive } from "./src/provider-intake";
import { connectProvider, providerSource } from "./src/provider-sources";
import { permit } from "./src/provider-worker";
import { channelsSection, settingsApply, settingsQuery } from "./src/settings";

import { postOptions, removeSource, saveSource, targetOptions } from "./src/target-options";
export default defineExtension({
  commands: [
    postOptions,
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
    post,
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
  storage: channelStorage,
  skills: [
    defineSkill({
      id: "pst-channels",
      title: l10n("skills.channels", "Configure Slack channels"),
      source: packageAsset("./skills/pst-channels", import.meta.url),
    }),
  ],
});
