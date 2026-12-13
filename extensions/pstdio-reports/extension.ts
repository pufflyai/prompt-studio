import {
  defineExtension,
  defineKeybinding,
  defineResourceKind,
  defineTemplateType,
  packageAsset,
} from "@pstdio/sdk/extensions";
import { reportTemplates } from "./report-templates";
import { deleteReportCommand } from "./src/commands/delete-report";
import { exportReportCommand, redirectReportCommand } from "./src/commands/export-report";
import { readReportCommand } from "./src/commands/read-report";
import { saveReportCommand } from "./src/commands/save-report";
import { reportTemplateCommands } from "./src/commands/template-commands";
import { writeReportCommand } from "./src/commands/write-report";

const reportTemplateCommandRefs = {
  list: reportTemplateCommands.list.ref,
  read: reportTemplateCommands.read.ref,
  save: reportTemplateCommands.save.ref,
  delete: reportTemplateCommands.delete.ref,
};

export default defineExtension({
  translations: {
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    es: packageAsset("./l10n/es.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  resourceKinds: [defineResourceKind({ id: "report", prefix: "RP" })],
  commands: [
    exportReportCommand,
    redirectReportCommand,
    writeReportCommand,
    readReportCommand,
    saveReportCommand,
    deleteReportCommand,
    ...Object.values(reportTemplateCommands),
  ],
  keybindings: [
    defineKeybinding({
      id: "create-report",
      layer: "create",
      key: "R",
      action: { kind: "command", target: { command: writeReportCommand.ref } },
    }),
    ...(
      [
        ["read", "O", readReportCommand],
        ["save", "S", saveReportCommand],
      ] as const
    ).map(([id, key, command]) =>
      defineKeybinding({
        id: `current-${id}`,
        layer: "current",
        key,
        targetScope: "project",
        action: { kind: "command", target: { command: command.ref } },
      }),
    ),
  ],
  templateTypes: [
    defineTemplateType({
      id: "report",
      label: "Report",
      description: "Report templates",
      order: 40,
      commands: reportTemplateCommandRefs,
    }),
  ],
  templates: reportTemplates,
});
