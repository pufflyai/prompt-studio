import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import { AvailableExtensionDetail } from "./available-extension-detail";

test("pack members are inspectable before any member code is installed", () => {
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <AvailableExtensionDetail
        extension={{
          installName: "alice.writing",
          extensionId: "alice.writing",
          displayName: "Writing",
          description: "Writing tools",
          extensionPack: ["pstdio.notes", "bob.reports"],
          installed: false,
          origin: {
            kind: "registry",
            url: "https://registry.example",
            path: "alice.writing",
            ref: "psx:https://registry.example",
          },
        }}
        metadata={undefined}
        loadingContributions={false}
        onInstall={() => {}}
      />
    </ChakraProvider>,
  );
  expect(markup).toContain("pstdio.notes");
  expect(markup).toContain("bob.reports");
  expect(markup).toContain("extension-pack-members");
});

test("available Git extensions show source contributions when catalog and manifest identities differ", () => {
  const metadata: DashboardExtensionMetadata = {
    extensions: [{ id: "source.tool", name: "tool", displayName: "Source tool", sourcePath: "" }],
    commands: [{ id: "source.tool.command.run", extensionId: "source.tool", title: "Run source tool" }],
    menuContributions: [],
    modes: [],
    pages: [],
    views: [],
    viewMenus: [],
    placements: [],
    resourceKinds: [],
    navigationItems: [],
    navigationTrees: [],
    statusBarItems: [],
    settingsPanels: [],
    diagnostics: [],
  };
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <AvailableExtensionDetail
        extension={{
          installName: "tool",
          extensionId: "catalog.tool",
          displayName: "Catalog tool",
          description: "A Git extension",
          installed: false,
          origin: { kind: "git", url: "https://example.com/tools.git", ref: "main", path: "tool" },
        }}
        metadata={metadata}
        loadingContributions={false}
        onInstall={() => {}}
      />
    </ChakraProvider>,
  );
  expect(markup).toContain("catalog.tool");
  expect(markup).toContain("Run source tool");
});
