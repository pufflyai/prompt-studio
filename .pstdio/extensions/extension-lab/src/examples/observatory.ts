import { defineExtension, defineNavigationItem, definePage, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { defineExampleEnvironment } from "../definition";
import { observatoryCommands, resolveTarget } from "../observatory/commands";
import { observatoryPages } from "../observatory/refs";
import { logView, observatoryViews, planView, skyView, targetView } from "../observatory/views";

const { theme, mode, resourceKind } = defineExampleEnvironment({
  name: "observatory",
  label: "Observatory",
  icon: "telescope",
  resourceIcon: "sparkle",
  regions: ["main"],
  chrome: { sidenav: false, activity: false },
});
const plan = definePage({
  id: observatoryPages.plan.id,
  title: l10n("pages.observatory", "Observatory"),
  icon: "telescope",
  path: "observatory",
  mode: mode.ref,
  main: { kind: "view", view: planView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const log = definePage({
  id: observatoryPages.log.id,
  title: l10n("pages.observatoryLog", "Log"),
  icon: "table",
  path: "observatory/log",
  mode: mode.ref,
  parent: plan.ref,
  main: { kind: "view", view: logView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const sky = definePage({
  id: observatoryPages.sky.id,
  title: l10n("pages.observatorySky", "Sky"),
  icon: "sparkles",
  path: "observatory/sky",
  mode: mode.ref,
  parent: plan.ref,
  main: { kind: "view", view: skyView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const target = definePage({
  id: observatoryPages.target.id,
  title: l10n("pages.observatoryTarget", "Target"),
  icon: "sparkle",
  path: "observatory/target",
  mode: mode.ref,
  parent: plan.ref,
  resource: { kinds: [resourceKind.ref] },
  main: { kind: "view", view: targetView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export default defineExtension({
  commands: Object.values(observatoryCommands),
  modes: [mode],
  themes: [theme],
  resourceKinds: [{ ...resourceKind, resolve: resolveTarget.ref }],
  views: observatoryViews,
  pages: [plan, log, sky, target],
  navigationItems: [
    defineNavigationItem({
      id: "observatory",
      label: l10n("navigation.observatory", "Observatory"),
      icon: "telescope",
      owner: workbenchModes.project,
      group: "Examples",
      slot: "content",
      action: { kind: "page", page: plan.ref },
    }),
  ],
});
