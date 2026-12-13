import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import i18n, { getDashboardLocalePreference, setDashboardLocalePreference } from "@/i18n/config";
import { SUPPORTED_I18N_CODES } from "@/i18n/languages";
import { createWorkbench } from "../../model";
import { createWorkbenchCommandPaletteEntries } from "../command-palette/command-palette";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { SidePanelBubble } from "./side-panel-bubble";

test.each(SUPPORTED_I18N_CODES)("the side panel launcher and keyboard commands use %s", async (locale) => {
  const previous = getDashboardLocalePreference();
  const workbench = createWorkbench();
  try {
    await setDashboardLocalePreference(locale);
    const markup = renderToStaticMarkup(
      <WorkbenchThemeProvider>
        <SidePanelBubble workbench={workbench} buttonRef={{ current: null }} bottom="0" isOpen={false} />
      </WorkbenchThemeProvider>,
    );
    expect(markup).toContain(`aria-label="${i18n.t("openSidePanel", { ns: "workbench" })}"`);
    const nextTab = createWorkbenchCommandPaletteEntries({ workbench, onClose() {} }).find(
      (entry) => entry.commandId === "workbench.keyboard.ArrowRight",
    );
    expect(nextTab).toMatchObject({
      label: i18n.t("nextTab", { ns: "workbench" }),
      group: i18n.t("panelsAndTabs", { ns: "workbench" }),
    });
    const firstTab = workbench.keyboard.catalog().find((shortcut) => shortcut.id === "workbench.keyboard.tab.1");
    expect(firstTab?.label).toBe(i18n.t("selectTabNumber", { ns: "workbench", number: 1 }));
  } finally {
    await workbench.dispose();
    await setDashboardLocalePreference(previous);
  }
});

test("registered actions and parameter choices follow later language changes", async () => {
  const previous = getDashboardLocalePreference();
  await setDashboardLocalePreference("en");
  const workbench = createWorkbench();
  try {
    const command = workbench.commands.getCommand("workbench.reopenPageContent")?.command;
    const move = workbench.commands.getCommand("workbench.movePanel")?.command;
    const original = command?.label;
    expect(original).toBe(i18n.t("restoreMain", { ns: "workbench" }));
    await setDashboardLocalePreference("sv");
    expect(command?.label).toBe(i18n.t("restoreMain", { ns: "workbench" }));
    expect(command?.label).not.toBe(original);
    const choices = move?.params?.region?.options;
    expect(choices).toContainEqual({ value: "main", label: i18n.t("main", { ns: "workbench" }) });
  } finally {
    await workbench.dispose();
    await setDashboardLocalePreference(previous);
  }
});
