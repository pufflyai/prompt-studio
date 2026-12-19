import type { ListExtensionAppearanceResponse } from "@pstdio/sdk/api";
import type { FileIconThemePreferenceOption, ThemePreferenceOption } from "@pstdio/ui";
import { historicalContributionId } from "pstdio-api-contracts/extension-host";
import { getRuntimeCollections } from "@/lib/sync/collections";
import {
  localizeExtensionAppearance,
  type ResolvedWorkbenchExtensionAppearance,
} from "@/shared/extensions/extension-localization";
import type { Disposable, WorkbenchModuleContext } from "@/workbench/public/index";

const appearanceAliases = (record: { extensionId: string; localId?: string }, kind: string) => {
  const previous =
    record.localId && historicalContributionId({ extensionId: record.extensionId, kind, id: record.localId });
  return previous ? { aliases: [previous] } : {};
};

const toThemePreference = (theme: ResolvedWorkbenchExtensionAppearance["themes"][number]) =>
  ({
    id: theme.id,
    ...appearanceAliases(theme, "theme"),
    title: theme.title,
    mode: theme.mode,
    tokens: theme.tokens,
    monacoTheme: theme.monacoTheme,
  }) satisfies ThemePreferenceOption;

const toFileIconThemePreference = (theme: ResolvedWorkbenchExtensionAppearance["fileIconThemes"][number]) =>
  ({
    id: theme.id,
    ...appearanceAliases(theme, "file-icon-theme"),
    title: theme.title,
    definitions: theme.definitions,
    fileExtensions: theme.fileExtensions,
    fileNames: theme.fileNames,
    defaults: theme.defaults,
    fonts: theme.fonts,
  }) satisfies FileIconThemePreferenceOption;

export const resolveExtensionAppearancePreferences = (
  rawAppearance: ListExtensionAppearanceResponse,
  owner = getRuntimeCollections(),
  projectId?: string,
) => {
  const appearance = localizeExtensionAppearance(rawAppearance, owner, projectId);
  return {
    themes: appearance.themes.map(toThemePreference),
    fileIconThemes: appearance.fileIconThemes.map(toFileIconThemePreference),
  };
};

export const registerExtensionAppearance = (
  ctx: Pick<WorkbenchModuleContext, "themes" | "fileIconThemes">,
  appearance: ReturnType<typeof resolveExtensionAppearancePreferences>,
) => {
  let themeDisposable: Disposable | undefined;
  let fileIconThemeDisposable: Disposable | undefined;
  let themeSignature: string | undefined;
  let fileIconSignature: string | undefined;
  const update = (next: typeof appearance) => {
    const themes = JSON.stringify(next.themes);
    if (themes !== themeSignature) {
      const previous = themeDisposable;
      themeDisposable = next.themes.length ? ctx.themes.register(next.themes) : undefined;
      previous?.dispose();
      themeSignature = themes;
    }
    const icons = JSON.stringify(next.fileIconThemes);
    if (icons !== fileIconSignature) {
      const previous = fileIconThemeDisposable;
      fileIconThemeDisposable = next.fileIconThemes.length
        ? ctx.fileIconThemes.register(next.fileIconThemes)
        : undefined;
      previous?.dispose();
      fileIconSignature = icons;
    }
  };
  update(appearance);
  return {
    update,
    dispose() {
      themeDisposable?.dispose();
      fileIconThemeDisposable?.dispose();
    },
  };
};
