import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineSchedule,
  defineStatusBarItem,
  defineView,
  l10n,
  packageAsset,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { commands } from "./src/commands";

const meter = defineView({
  id: "meter",
  title: l10n("views.meter", "Agent quotas"),
  icon: "hourglass",
  body: {
    kind: "webview",
    entry: packageAsset("./src/meter-view.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.query"],
  },
});

const details = defineView({
  id: "details",
  title: l10n("views.details", "Agent quotas"),
  icon: "hourglass",
  body: {
    kind: "webview",
    entry: packageAsset("./src/details-view.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.query"],
  },
});

const dashboard = defineView({
  id: "dashboard",
  title: l10n("views.details", "Agent quotas"),
  icon: "gauge",
  body: {
    kind: "webview",
    entry: packageAsset("./src/dashboard-view.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.query"],
  },
});

const quotasPage = definePage({
  id: "quotas",
  title: l10n("views.details", "Agent quotas"),
  icon: "gauge",
  path: "quotas",
  mode: workbenchModes.project,
  main: { kind: "view", view: dashboard.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export default defineExtension({
  defaultLocale: "en",
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  views: [meter, details, dashboard],
  pages: [quotasPage],
  navigationItems: [
    defineNavigationItem({
      id: "quotas",
      owner: workbenchModes.project,
      label: l10n("views.details", "Agent quotas"),
      icon: "gauge",
      action: { kind: "page", page: quotasPage.ref },
    }),
  ],
  schedules: [
    defineSchedule({
      id: "quota-history",
      title: l10n("details.schedule", "Record quota history"),
      schedule: "0 * * * *",
      command: commands.quotas.ref,
    }),
  ],
  commands: Object.values(commands),
  statusBarItems: [
    defineStatusBarItem({
      id: "agent-quotas",
      view: meter.ref,
      popover: details.ref,
      slot: workbenchSlots.statusBarTrailing,
    }),
  ],
});
