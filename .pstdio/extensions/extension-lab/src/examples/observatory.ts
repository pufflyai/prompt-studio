import { defineExtension, defineNavigationItem, definePage, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { defineExampleEnvironment } from "../definition";
import { observatoryCommands, resolveTarget } from "../observatory/commands";
import { observatoryPages } from "../observatory/refs";
import { logView, observatoryViews, planView, tonightView } from "../observatory/views";

const { theme, mode, resourceKind } = defineExampleEnvironment({
  name: "observatory",
  label: "Observatory",
  icon: "telescope",
  resourceIcon: "sparkle",
  regions: ["main"],
  chrome: { sidenav: false, activity: false, status: false },
});
const tonight = definePage({
  id: observatoryPages.tonight.id,
  title: l10n("pages.observatory", "Observatory"),
  icon: "telescope",
  path: "observatory",
  mode: mode.ref,
  params: { selection: { type: "string" } },
  main: { kind: "view", view: tonightView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const plan = definePage({
  id: observatoryPages.plan.id,
  title: l10n("pages.observatoryPlan", "Plan"),
  icon: "columns-3",
  path: "observatory/plan",
  mode: mode.ref,
  parent: tonight.ref,
  main: { kind: "view", view: planView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const log = definePage({
  id: observatoryPages.log.id,
  title: l10n("pages.observatoryLog", "Log"),
  icon: "table",
  path: "observatory/log",
  mode: mode.ref,
  parent: tonight.ref,
  main: { kind: "view", view: logView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export default defineExtension({
  commands: Object.values(observatoryCommands),
  modes: [mode],
  themes: [theme],
  resourceKinds: [{ ...resourceKind, resolve: resolveTarget.ref }],
  views: observatoryViews,
  pages: [tonight, plan, log],
  navigationItems: [
    defineNavigationItem({
      id: "observatory",
      label: l10n("navigation.observatory", "Observatory"),
      icon: "telescope",
      owner: workbenchModes.project,
      group: "Examples",
      slot: "content",
      action: { kind: "page", page: tonight.ref },
    }),
  ],
});
