import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getWorkbenchLocalization, workbenchMessages } from "@/workbench/model/shared/localization";
import { createWorkbench } from "../../model";
import { createWorkbenchCommandPaletteEntries } from "../command-palette/command-palette";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { SidePanelBubble } from "./side-panel-bubble";

test.each(Object.keys(workbenchMessages))("the side panel launcher and keyboard commands use %s", async (locale) => {
  const i18n = getWorkbenchLocalization();
  const previous = i18n.language;
  const workbench = createWorkbench();
  try {
    await i18n.changeLanguage(locale);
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
    await i18n.changeLanguage(previous);
  }
});

test("registered actions and parameter choices follow later language changes", async () => {
  const i18n = getWorkbenchLocalization();
  const previous = i18n.language;
  await i18n.changeLanguage("en");
  const workbench = createWorkbench();
  try {
    const command = workbench.commands.getCommand("workbench.reopenPageContent")?.command;
    const move = workbench.commands.getCommand("workbench.movePanel")?.command;
    const original = command?.label;
    expect(original).toBe(i18n.t("restoreMain", { ns: "workbench" }));
    await i18n.changeLanguage("sv");
    expect(command?.label).toBe(i18n.t("restoreMain", { ns: "workbench" }));
    expect(command?.label).not.toBe(original);
    const choices = move?.params?.region?.options;
    expect(choices).toContainEqual({ value: "main", label: i18n.t("main", { ns: "workbench" }) });
  } finally {
    await workbench.dispose();
    await i18n.changeLanguage(previous);
  }
});
