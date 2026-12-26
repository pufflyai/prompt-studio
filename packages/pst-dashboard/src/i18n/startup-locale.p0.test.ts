import { expect, spyOn, test } from "bun:test";
import { createInstance } from "i18next";
import { dashboardBackend, dashboardCatalogs, englishResources } from "./resources";

test("the English fallback is ready immediately and changing languages loads only the requested catalogs", async () => {
  const i18n = createInstance();
  const ready = i18n.use(dashboardBackend).init({
    resources: { en: { ...englishResources } },
    ns: Object.keys(englishResources),
    partialBundledLanguages: true,
    lng: "en",
    fallbackLng: "en",
  });
  expect(i18n.isInitialized).toBe(true);
  expect(i18n.t("cancel", { ns: "workbench" })).toBe("Cancel");
  await ready;
  expect(i18n.hasResourceBundle("fr", "workbench")).toBe(false);
  await i18n.changeLanguage("fr");
  expect(i18n.t("cancel", { ns: "workbench" })).toBe("Annuler");
  expect(i18n.t("appearance.language", { ns: "settings" })).toBe("Langue");
  expect(i18n.hasResourceBundle("sv", "settings")).toBe(false);
});

test("a stalled language releases the backend slot for later requests", async () => {
  const local = createInstance();
  await local.use(dashboardBackend).init({
    resources: { en: { ...englishResources } },
    ns: ["settings"],
    partialBundledLanguages: true,
    maxParallelReads: 1,
    lng: "en",
    fallbackLng: "en",
  });
  const catalog = await dashboardCatalogs.fr();
  const pending = Promise.withResolvers<typeof catalog>();
  const load = spyOn(dashboardCatalogs, "fr").mockReturnValueOnce(pending.promise);
  try {
    await local.changeLanguage("fr");
    expect(local.resolvedLanguage).toBe("en");
    await local.changeLanguage("sv");
    expect(local.resolvedLanguage).toBe("sv");
    pending.resolve(catalog);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(local.hasResourceBundle("fr", "settings")).toBe(false);
  } finally {
    pending.resolve(catalog);
    load.mockRestore();
  }
});
