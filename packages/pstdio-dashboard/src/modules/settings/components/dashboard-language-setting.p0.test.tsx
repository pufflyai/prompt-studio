import { expect, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import i18n, { getDashboardLocalePreference, setDashboardLocalePreference } from "@/i18n/config";
import { DashboardHostPreferences } from "@/workbench/integration/dashboard-host-preferences";
import { createWorkbench } from "../../../workbench/model";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { DashboardLanguageSetting } from "./dashboard-language-setting";

test("the language setting offers system, English and Swedish and writes to the shared locale preference", async () => {
  const workbench = createWorkbench();
  workbench.preferences.registerSchema({ properties: { "dashboard.locale": { type: "string", scope: "user" } } });
  const previous = getDashboardLocalePreference();
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const wasActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  // The SDK checks the trigger ref against HTMLElement even when the test renderer supplies null.
  const needsHTMLElement = typeof HTMLElement === "undefined";
  if (needsHTMLElement) Object.defineProperty(globalThis, "HTMLElement", { value: class {}, configurable: true });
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
    const row = () => renderer!.root.findByType(ParamEditorRow).props;
    expect(row().param.options.map(({ id }: { id: string }) => id)).toEqual(
      expect.arrayContaining(["system", "en", "sv"]),
    );
    await act(async () => row().onChange("language", "sv"));
    expect(workbench.preferences.getValue("dashboard.locale")).toBe("sv");
    expect(row().param.defaultValue).toBe("sv");
    await act(async () => row().onChange("language", "en"));
    expect(i18n.resolvedLanguage).toBe("en");
  } finally {
    await act(async () => {
      renderer?.unmount();
      await setDashboardLocalePreference(previous);
    });
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = wasActEnvironment;
    if (needsHTMLElement) Reflect.deleteProperty(globalThis, "HTMLElement");
  }
});
