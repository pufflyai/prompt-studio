import { describe, expect, test } from "bun:test";
import i18n from "./config";
import { SUPPORTED_I18N_CODES } from "./languages";
import { englishResources } from "./resources";

const messages = (value: unknown, prefix = ""): [string, string][] => {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, entry]) =>
    typeof entry === "string" ? [[prefix + key, entry]] : messages(entry, `${prefix}${key}.`),
  );
};
const variables = (message: string) => [...message.matchAll(/{{\s*([^}]+?)\s*}}/g)].map((match) => match[1]).sort();

const expectPluralCoverage = (lng: string, ns: string, key: string, source: string, catalog: Map<string, string>) => {
  const base = key.slice(0, -"_other".length);
  for (const count of [0, 1, 2, 1_000_000]) {
    const details = i18n.t(base, { lng, ns, count, returnDetails: true });
    expect(details.usedLng, `${ns}:${base} (${count})`).toBe(lng);
    const translation = catalog.get(details.exactUsedKey);
    expect(translation?.trim(), `${ns}:${details.exactUsedKey}`).toBeTruthy();
    expect(variables(translation!), `${ns}:${details.exactUsedKey}`).toEqual(variables(source));
  }
};

describe("dashboard i18n resources", () => {
  for (const lng of SUPPORTED_I18N_CODES) {
    test(`${lng} covers every dashboard message and interpolation variable`, async () => {
      await i18n.reloadResources([lng], Object.keys(englishResources));
      for (const [ns, english] of Object.entries(englishResources)) {
        const translation = i18n.getResourceBundle(lng, ns);
        expect(translation).toBeDefined();
        const catalog = new Map(messages(translation));
        for (const [key, source] of messages(english)) {
          if (key.endsWith("_one")) continue;
          if (key.endsWith("_other")) {
            expectPluralCoverage(lng, ns, key, source, catalog);
          } else {
            const translation = catalog.get(key);
            expect(translation?.trim(), `${ns}:${key}`).toBeTruthy();
            expect(variables(translation!), `${ns}:${key}`).toEqual(variables(source));
          }
        }
      }
    });
  }
});
