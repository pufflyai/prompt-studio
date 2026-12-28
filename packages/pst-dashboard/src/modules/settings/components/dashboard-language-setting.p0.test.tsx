import { expect, spyOn, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { SettingsField } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import i18n, { getDashboardLocalePreference, setDashboardLocalePreference } from "@/i18n/config";
import { dashboardCatalogs } from "@/i18n/resources";
import { DashboardHostPreferences } from "@/shared/workbench/dashboard-host-preferences";
import { createWorkbench } from "@/workbench/public/index";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import { DashboardLanguageSetting } from "./dashboard-language-setting";

test("the language setting offers system, English and Swedish and writes to the shared locale preference", async () => {
  const workbench = createWorkbench();
  workbench.preferences.registerSchema({ properties: { "dashboard.locale": { type: "string", scope: "user" } } });
  const previous = getDashboardLocalePreference();
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const wasActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const root = Object.assign(new EventTarget(), {
    nodeType: 9,
    body: { nodeType: 1 },
    getRootNode: () => root,
  }) as unknown as Document;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <EnvironmentProvider value={root}>
          <WorkbenchThemeProvider>
            <DashboardHostPreferences workbench={workbench} />
            <DashboardLanguageSetting workbench={workbench} />
          </WorkbenchThemeProvider>
        </EnvironmentProvider>,
      );
    });
    const row = () => renderer!.root.findByType(SettingsField).props.field;
    expect(row().options.map(({ id }: { id: string }) => id)).toEqual(expect.arrayContaining(["system", "en", "sv"]));
    await act(async () => row().onChange("sv"));
    expect(workbench.preferences.getValue("dashboard.locale")).toBe("sv");
    expect(row().value).toBe("sv");
    await act(async () => row().onChange("en"));
    expect(i18n.resolvedLanguage).toBe("en");

    // A failed asset request must keep the previous choice and report the failure to its original view.
    const catalog = await dashboardCatalogs.ja();
    const pending = Promise.withResolvers<typeof catalog>();
    i18n.removeResourceBundle("ja", "settings");
    const load = spyOn(dashboardCatalogs, "ja").mockRejectedValueOnce(new Error("offline"));
    try {
      await act(async () => row().onChange("ja"));
      expect(i18n.resolvedLanguage).toBe("en");
      expect(row().value).toBe("en");
      expect(workbench.notifications.listNotifications()).toMatchObject([
        { level: "error", message: expect.stringContaining(i18n.t("saveFailed", { ns: "workbench" })) },
      ]);

      // The registry serializes writes to the same preference. A stalled read must release the next write.
      load.mockReturnValue(pending.promise);
      await act(async () => {
        await Promise.all([row().onChange("ja"), row().onChange("sv")]);
      });
      expect(workbench.preferences.getValue("dashboard.locale")).toBe("sv");
      expect(row().value).toBe("sv");
      pending.resolve(catalog);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(i18n.resolvedLanguage).toBe("sv");
      expect(i18n.hasResourceBundle("ja", "settings")).toBe(false);
    } finally {
      load.mockRestore();
      pending.resolve(catalog);
      i18n.addResourceBundle("ja", "settings", catalog.settings);
    }
  } finally {
    await act(async () => {
      renderer?.unmount();
      await setDashboardLocalePreference(previous);
    });
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = wasActEnvironment;
  }
});
