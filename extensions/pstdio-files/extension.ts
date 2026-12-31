import { defineExtension, packageAsset } from "@pstdio/sdk/extensions";
import { removeEntry, showDeleteEntry } from "./src/delete-entry";
import { filesTree, fileView } from "./src/file-views";
import { createDirectory, createFile, renameEntry } from "./src/files";
import { openFiles } from "./src/navigation";
import { files, folders } from "./src/pages";
import { fileSearch } from "./src/search";
import { sidebar, sidebarView } from "./src/sidebar";
export default defineExtension({
  defaultLocale: "en",
  translations: {
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    es: packageAsset("./l10n/es.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  commands: [openFiles, createDirectory, createFile, renameEntry, showDeleteEntry, removeEntry],
  commandPaletteResources: [fileSearch],
  views: [fileView, filesTree, sidebarView],
  pages: [folders, files],
  navigationTrees: [sidebar],
});
