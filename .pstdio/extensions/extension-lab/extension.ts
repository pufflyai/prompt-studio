import {
  defineExtension,
  defineKeybinding,
  type NavigationItemContribution,
  type PageContribution,
  type ViewContribution,
} from "@pstdio/sdk/extensions";
import { marmaladeCommands } from "./src/apps/marmalade/marmalade-commands";
import boombox from "./src/examples/boombox";
import kiln from "./src/examples/kiln";
import marmalade from "./src/examples/marmalade";
import observatory from "./src/examples/observatory";
import pigeon from "./src/examples/pigeon";
import remix from "./src/examples/remix";
import scribble from "./src/examples/scribble";
import zipline from "./src/examples/zipline";
import { labKinds } from "./src/lab-records";
import { commands } from "./src/state-commands";
import { createZiplineIssue } from "./src/zipline-commands";

const examples = [scribble, boombox, zipline, pigeon, kiln, marmalade, observatory];
export default defineExtension({
  storage: { kinds: labKinds },
  defaultLocale: "en",
  commands: [
    createZiplineIssue,
    ...Object.values(commands),
    ...Object.values(marmaladeCommands),
    ...kiln.commands,
    ...pigeon.commands,
    ...scribble.commands,
    ...zipline.commands,
    ...observatory.commands,
    ...remix.commands,
  ],
  modes: [...examples.flatMap((example) => example.modes), ...remix.modes],
  placements: [...scribble.placements, ...boombox.placements, ...kiln.placements],
  themes: examples.flatMap((example) => example.themes),
  resourceKinds: examples.flatMap((example) => example.resourceKinds),
  views: [...examples.flatMap<ViewContribution>((example) => example.views), ...remix.views],
  pages: [...examples.flatMap<PageContribution>((example) => example.pages), ...remix.pages],
  keybindings: [
    ...marmalade.keybindings,
    ...examples.flatMap((example, index) =>
      example.navigationItems.slice(0, 1).map((navigation) =>
        defineKeybinding({
          id: `keyboard-example-${index}`,
          layer: "go",
          key: example === scribble ? "R" : navigation.id[0]!.toUpperCase(),
          action: navigation.action,
        }),
      ),
    ),
  ],
  navigationItems: [
    ...examples.flatMap<NavigationItemContribution>((example) => example.navigationItems),
    ...remix.navigationItems,
  ],
});
