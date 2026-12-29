import { defineNavigationItem, definePage, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { defineExampleEnvironment } from "../definition";
import { captureFrame, observatoryCommands, resolveTarget, skipTarget, startTarget } from "../observatory/commands";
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
  view: tonightView.ref,
});
const plan = definePage({
  id: observatoryPages.plan.id,
  title: l10n("pages.observatoryPlan", "Plan"),
  icon: "columns-3",
  path: "observatory/plan",
  mode: mode.ref,
  parent: tonight.ref,
  view: planView.ref,
});
const log = definePage({
  id: observatoryPages.log.id,
  title: l10n("pages.observatoryLog", "Log"),
  icon: "table",
  path: "observatory/log",
  mode: mode.ref,
  parent: tonight.ref,
  view: logView.ref,
});
export default {
  commands: Object.values(observatoryCommands),
  modes: [mode],
  themes: [theme],
  resourceKinds: [
    {
      ...resourceKind,
      resolve: resolveTarget.ref,
      // Actions belong to the target, so every row and card that represents one has them in its menu.
      actions: [
        {
          command: startTarget.ref,
          icon: "play",
          disabledWhen: { metadata: { status: "imaging" } },
          disabledReason: "The telescope is already on this one.",
        },
        { command: captureFrame.ref, icon: "aperture", when: { metadata: { status: "imaging" } } },
        { command: skipTarget.ref, icon: "cloud", when: { metadata: { status: "queued" } } },
      ],
    },
  ],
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
};
