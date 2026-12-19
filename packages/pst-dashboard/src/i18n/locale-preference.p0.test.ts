import { expect, test } from "bun:test";
import i18n, {
  getDashboardLocalePreference,
  restoreDashboardLocalePreference,
  setDashboardLocalePreference,
} from "./config";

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
