import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { pigeonCommands, resolvePigeonMessage } from "../apps/pigeon-commands";
import { pigeonComposerView } from "../apps/pigeon-composer-view";
import { pigeonInboxView } from "../apps/pigeon-inbox-view";
import { pigeonMailboxesView } from "../apps/pigeon-mailboxes-view";
import { pigeonFolders } from "../apps/pigeon-messages";
import { pigeonReaderView } from "../apps/pigeon-reader-view";
import { readPigeon } from "../apps/pigeon-storage";
import { defineExampleEnvironment } from "../definition";
import { pigeonComposer, pigeonDraftKind, pigeonHomePage, pigeonReader } from "../pigeon-refs";
import { examplesChanged } from "../state-events";

const environment = defineExampleEnvironment({
  name: "pigeon",
  label: "Pigeon",
  icon: "Feather",
  resourceIcon: "mail-open",
  regions: ["main", "side"],
  chrome: { sidenav: pigeonMailboxesView.ref, activity: false, status: false },
  regionSettings: {
    sidenav: { size: { defaultPx: 180, minPx: 140, maxPx: 260 }, canClose: false },
    // A message opens in a window over the inbox. It can be docked beside it.
    side: { size: { defaultPx: 640, minPx: 320 }, presentation: "floating" },
  },
});
const draftKind = defineResourceKind({
  id: pigeonDraftKind.id,
  label: l10n("resources.pigeonDraft", "Message draft"),
  icon: "pen-line",
});
const page = definePage({
  id: pigeonHomePage.id,
  title: l10n("pages.pigeon", "Pigeon"),
  icon: "Feather",
  path: "pigeon",
  mode: environment.mode.ref,
  main: {
    kind: "view",
    view: pigeonInboxView.ref,
    cardinality: "one",
    presentation: "page",
    tab: {
      refreshEvents: [examplesChanged],
      query: async (ctx) => {
        const { folder } = await readPigeon(ctx);
        return { label: folder, icon: pigeonFolders.find(({ label }) => label === folder)?.icon };
      },
    },
  },
  slots: [
    {
      id: pigeonReader.id,
      region: "side",
      item: {
        kind: "binding",
        binding: { kinds: [environment.resourceKind.ref], view: pigeonReaderView.ref, cardinality: "one" },
      },
    },
    {
      id: pigeonComposer.id,
      region: "side",
      item: {
        kind: "binding",
        binding: { kinds: [draftKind.ref], view: pigeonComposerView.ref, cardinality: "one" },
      },
    },
  ],
});
const navigation = defineNavigationItem({
  id: "pigeon",
  label: l10n("navigation.pigeon", "Pigeon"),
  icon: "Feather",
  owner: workbenchModes.project,
  group: "Examples",
  slot: "content",
  action: { kind: "page", page: page.ref },
});
export const example = { ...environment, page, navigation };
export default defineExtension({
  commands: Object.values(pigeonCommands),
  modes: [environment.mode],
  themes: [environment.theme],
  resourceKinds: [{ ...environment.resourceKind, resolve: resolvePigeonMessage.ref }, draftKind],
  pages: [page],
  views: [pigeonMailboxesView, pigeonInboxView, pigeonReaderView, pigeonComposerView],
  navigationItems: [navigation],
});
