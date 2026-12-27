import { expect, spyOn, test } from "bun:test";
import i18n, {
  getDashboardLocalePreference,
  restoreDashboardLocalePreference,
  restoreInitialDashboardLocale,
  setDashboardLocalePreference,
} from "./config";
import { dashboardCatalogs } from "./resources";

test("the dashboard defaults to the system language and can return to it after an explicit choice", async () => {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const previous = getDashboardLocalePreference();
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { languages: ["sv-SE", "en"], language: "sv-SE" },
  });
  try {
    expect(previous).toBe("system");
    await setDashboardLocalePreference(previous);
    expect(i18n.resolvedLanguage).toBe("sv");
    await setDashboardLocalePreference("en");
    expect(i18n.resolvedLanguage).toBe("en");
    await setDashboardLocalePreference("system");
    expect(i18n.resolvedLanguage).toBe("sv");
  } finally {
    if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
    else Reflect.deleteProperty(globalThis, "navigator");
    await setDashboardLocalePreference(previous);
  }
});

test("the dashboard locale choice switches between English and Swedish", async () => {
  const previous = getDashboardLocalePreference();
  try {
    await setDashboardLocalePreference("sv");
    expect(getDashboardLocalePreference()).toBe("sv");
    expect(i18n.resolvedLanguage).toBe("sv");
    expect(i18n.t("appearance.language", { ns: "settings" })).toBe("Språk");
    await setDashboardLocalePreference("en");
    expect(getDashboardLocalePreference()).toBe("en");
    expect(i18n.t("appearance.language", { ns: "settings" })).toBe("Language");
  } finally {
    await setDashboardLocalePreference(previous);
  }
});

test("regional tags written through the shared preference select the supported translation", async () => {
  const previous = getDashboardLocalePreference();
  try {
    for (const [tag, expected] of [
      ["en-US", "en"],
      ["zh-HK", "zh-Hant"],
      ["zh-TW", "zh-Hant"],
      ["zh-CN", "zh-Hans"],
      ["zh-Hans-TW", "zh-Hans"],
    ] as const) {
      await setDashboardLocalePreference(tag);
      expect(getDashboardLocalePreference()).toBe(expected);
      expect(i18n.resolvedLanguage).toBe(expected);
    }
    await expect(setDashboardLocalePreference("xx-YY")).rejects.toThrow("Unsupported dashboard locale");
  } finally {
    await setDashboardLocalePreference(previous);
  }
});

test("the desktop language survives replacing the renderer's browser storage", async () => {
  const values = new Map<string, string>();
  const openDesktopStorage = () => ({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const previous = getDashboardLocalePreference();
  try {
    await restoreDashboardLocalePreference(openDesktopStorage());
    await setDashboardLocalePreference("sv");
    await restoreDashboardLocalePreference();
    await restoreDashboardLocalePreference(openDesktopStorage());
    expect(getDashboardLocalePreference()).toBe("sv");
    expect(i18n.resolvedLanguage).toBe("sv");
  } finally {
    await restoreDashboardLocalePreference();
    await setDashboardLocalePreference(previous);
  }
});

test("script-specific Chinese can use a generic Chinese extension bundle", async () => {
  const previous = getDashboardLocalePreference();
  const namespace = "extension-zh-test";
  const title = "工作區";
  i18n.addResourceBundle("zh", namespace, { title });
  try {
    await setDashboardLocalePreference("zh-TW");
    expect(i18n.t("title", { ns: namespace })).toBe(title);
  } finally {
    i18n.removeResourceBundle("zh", namespace);
    await setDashboardLocalePreference(previous);
  }
});

test("desktop restore waits for both dashboard and workbench labels before mounting", async () => {
  const previous = getDashboardLocalePreference();
  const storage = {
    getItem: () => "fr-CA",
    setItem: () => {
      throw new Error("Restoring a preference must not write it");
    },
  };
  try {
    await restoreInitialDashboardLocale(storage, new AbortController().signal);
    expect(i18n.resolvedLanguage).toBe("fr");
    expect(i18n.t("appearance.language", { ns: "settings" })).toBe("Langue");
    expect(i18n.t("cancel", { ns: "workbench" })).toBe("Annuler");
  } finally {
    await restoreDashboardLocalePreference();
    await setDashboardLocalePreference(previous);
  }
});

test("a later selection wins if an earlier language is still loading", async () => {
  const previous = getDashboardLocalePreference();
  const values = new Map<string, string>();
  try {
    await restoreDashboardLocalePreference({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    });
    const slow = setDashboardLocalePreference("ko");
    const latest = setDashboardLocalePreference("en");
    await Promise.all([slow, latest]);
    expect(i18n.resolvedLanguage).toBe("en");
    expect(values.get("pstdio.locale")).toBe("en");
    expect(getDashboardLocalePreference()).toBe("en");
  } finally {
    await restoreDashboardLocalePreference();
    await setDashboardLocalePreference(previous);
  }
});

test("a startup timeout leaves the shell in English, ignores late assets and preserves the saved choice", async () => {
  const previous = getDashboardLocalePreference();
  const saved = new Map([["pstdio.locale", "fr"]]);
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  };
  await setDashboardLocalePreference("en");
  const catalog = await dashboardCatalogs.fr();
  i18n.removeResourceBundle("fr", "settings");
  const pending = Promise.withResolvers<typeof catalog>();
  const load = spyOn(dashboardCatalogs, "fr").mockReturnValueOnce(pending.promise);
  try {
    await restoreInitialDashboardLocale(storage, new AbortController().signal);
    expect(load).toHaveBeenCalled();
    expect(i18n.resolvedLanguage).toBe("en");
    pending.resolve(catalog);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(i18n.resolvedLanguage).toBe("en");
    expect(i18n.hasResourceBundle("fr", "settings")).toBe(false);
    expect(saved.get("pstdio.locale")).toBe("fr");
    await restoreDashboardLocalePreference(storage);
    expect(i18n.resolvedLanguage).toBe("fr");
  } finally {
    pending.resolve(catalog);
    load.mockRestore();
    i18n.addResourceBundle("fr", "settings", catalog.settings);
    await restoreDashboardLocalePreference();
    await setDashboardLocalePreference(previous);
  }
});

test("a superseded locale selection does not inherit a later failure or apply after cancellation", async () => {
  const previous = getDashboardLocalePreference();
  await setDashboardLocalePreference("en");
  const [fr, ja] = await Promise.all([dashboardCatalogs.fr(), dashboardCatalogs.ja()]);
  i18n.removeResourceBundle("fr", "settings");
  i18n.removeResourceBundle("ja", "settings");
  const pending = Promise.withResolvers<typeof fr>();
  const load = spyOn(dashboardCatalogs, "fr").mockReturnValueOnce(pending.promise);
  const failure = spyOn(dashboardCatalogs, "ja").mockRejectedValueOnce(new Error("offline"));
  try {
    const earlier = setDashboardLocalePreference("fr");
    await expect(setDashboardLocalePreference("ja")).rejects.toThrow();
    pending.resolve(fr);
    await earlier;
    expect(i18n.resolvedLanguage).toBe("en");
    expect(i18n.hasResourceBundle("fr", "settings")).toBe(false);
    const page = new AbortController();
    const startup = restoreInitialDashboardLocale({ getItem: () => "fr", setItem: () => {} }, page.signal);
    page.abort();
    await startup;
    expect(i18n.resolvedLanguage).toBe("en");
  } finally {
    load.mockRestore();
    failure.mockRestore();
    pending.resolve(fr);
    i18n.addResourceBundle("fr", "settings", fr.settings);
    i18n.addResourceBundle("ja", "settings", ja.settings);
    await restoreDashboardLocalePreference();
    await setDashboardLocalePreference(previous);
  }
});
