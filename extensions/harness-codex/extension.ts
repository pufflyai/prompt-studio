import { defineExtension, defineHarness, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { createCodexHarness } from "./src/harness";
import { provisionSkills } from "./src/hooks";
import { quotasCommand } from "./src/quotas";
export default defineExtension({
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  settings: {
    properties: {
      restartAfterQuotaReset: {
        type: "boolean",
        scope: "device",
        default: false,
        title: l10n("quota.restart.title", "Restart after quota reset"),
        description: l10n(
          "quota.restart.description",
          "Resume conversations stopped by quota limits 15 seconds after the limits reset. Manual stops stay stopped.",
        ),
      },
    },
  },
  commands: [quotasCommand],
  harnesses: [defineHarness(createCodexHarness())],
  hooks: [provisionSkills],
});
