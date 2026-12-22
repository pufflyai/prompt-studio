import { defineExtension, defineSkill, packageAsset } from "@pstdio/sdk/extensions";
import { browser } from "./src/browser";

export default defineExtension({
  ...browser,
  storage: { kinds: { skill: { indexes: [{ equality: ["name"] }] } } },
  skills: [defineSkill({ id: "project-skills", from: { records: { kind: "skill" } } })],
  defaultLocale: "en",
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
});
