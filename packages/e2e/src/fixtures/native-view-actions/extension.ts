import {
  defineCommand,
  definePage,
  defineSettingsPanel,
  defineSettingsSection,
  type ExtensionDefinition,
  params,
  type ViewContribution,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";

// This fixture keeps the format of extensions that were built before composed views. Prompt Studio still runs them.
const defineView = <const View extends Omit<ViewContribution, "ref">>(view: View) => ({
  ...view,
  ref: { kind: "view" as const, id: view.id },
});

const regions = defineCommand({
  id: "regions",
  title: "List regions",
  run: () => [
    { id: "eu", name: "Europe" },
    { id: "us", name: "America" },
    { id: "empty", name: "Empty" },
    { id: "error", name: "Error" },
  ],
});
let failed = false;
const copy = defineCommand({
  id: "copy",
  title: "Copy experiment reference",
  copyResultToClipboard: true,
  run: () => "experiment-reference",
});
const locales = defineCommand({
  id: "locales",
  title: "List locales",
  params: { region: params.text(), search: params.text() },
  run: async (_context, { region }) => {
    if (region === "error" && !failed) {
      failed = true;
      throw new Error("Options unavailable");
    }
    if (region === "empty") return [];
    await new Promise((resolve) => setTimeout(resolve, region === "eu" ? 300 : 20));
    return region === "us" ? [{ id: "en", name: "English" }] : [{ id: "de", name: "German" }];
  },
});
const input = {
  tags: params.multiSelect({
    label: "Tags",
    allowCustomValues: true,
    defaultValue: ["a,b"],
    options: [{ value: "known", label: "Known tag" }],
  }),
  search: params.text({ label: "Search locales" }),
  region: params.select({ required: true, options: { command: regions.ref, valueField: "id", labelField: "name" } }),
  locale: params.select({
    required: true,
    options: {
      command: locales.ref,
      valueField: "id",
      labelField: "name",
      params: { region: params.valueOf("region"), search: params.valueOf("search") },
    },
  }),
};
const run = defineCommand({
  id: "run",
  title: "Run experiment",
  params: { ...input, source: params.text() },
  run: async (context, values) => {
    await context.notify.toast({
      type: "success",
      title: "Experiment started",
      message: `${values.source}: ${values.region}/${values.locale} ${JSON.stringify(values.tags)}`,
    });
    return values;
  },
});
const toolbarActions = [
  { id: "copy", label: "Copy experiment reference", command: copy.ref },
  {
    id: "run",
    label: "Run experiment",
    command: run.ref,
    presentation: "primary" as const,
    params: { source: "toolbar" },
    input,
    submitLabel: "Start experiment",
  },
  { id: "disabled", label: "Disabled experiment", command: run.ref, disabled: true },
  { id: "hidden", label: "Hidden experiment", command: run.ref, when: "neverEnabled" },
];
const table = defineView({
  id: "table",
  title: "Experiments",
  body: { kind: "dataTable", toolbarActions, query: () => ({ rows: [] }) },
});
const board = defineView({
  id: "board",
  title: "Experiments board",
  body: { kind: "kanban", toolbarActions, query: () => ({ rows: [] }) },
});
const pages = [table, board].map((view) =>
  definePage({
    id: view.id,
    title: view.title,
    path: view.id,
    mode: workbenchModes.project,
    main: { kind: "view", view: view.ref, cardinality: "one" },
    slots: [],
  }),
);
const settingsActions = [
  ...toolbarActions,
  {
    id: "advanced",
    label: "Advanced experiment",
    command: run.ref,
    input: {
      ...input,
      note: params.text({ label: "Local note", metadata: { visibleWhen: { key: "region", equals: "eu" } } }),
    },
    presentation: "secondary" as const,
    submitLabel: "Apply advanced settings",
  },
];
const section = defineSettingsSection({
  id: "experiments",
  title: "Experiments",
  submenuIcon: "MessagesSquare",
  order: 50,
});
const settings = defineView({
  id: "experiments",
  title: "Experiment settings",
  body: {
    kind: "controls",
    toolbarActions: settingsActions,
    query: () => ({
      actionBindings: settingsActions.map(({ id }) => ({ id, groupId: "provider", params: { region: "eu" } })),
      credentialFields: { EXPERIMENT_ACCESS_TOKEN: "Experiment token" },
      groups: [
        {
          id: "provider",
          title: "Experiment provider",
          collapsible: true,
          defaultCollapsed: true,
          params: [{ id: "channel", type: "text", name: "Channel", singleLine: true, defaultValue: "demo" }],
        },
      ],
    }),
    onApply: async () => undefined,
  },
});
const definition: ExtensionDefinition = {
  commands: [regions, locales, run, copy],
  views: [table, board, settings],
  pages,
  settingsSections: [section],
  settingsPanels: [
    defineSettingsPanel({
      id: "experiments",
      view: settings.ref,
      section: section.ref,
      slot: workbenchSlots.projectSettings,
    }),
  ],
};
export default definition;
