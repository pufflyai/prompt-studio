import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import { AvailableExtensionDetail } from "./available-extension-detail";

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
  expect(markup).toContain('aria-expanded="false"');
});

test("an available registry extension shows when its offered version was released", () => {
  const metadata = {
    extensions: [{ id: "alice.notes", name: "notes", displayName: "Notes", version: "1.1.0", sourcePath: "" }],
    commands: [],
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
  const render = (publishedAt?: string, contributionsError?: string, releaseUnavailable = false) =>
    renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <AvailableExtensionDetail
          extension={{
            installName: "alice.notes",
            extensionId: "alice.notes",
            displayName: "Notes",
            publisher: "alice",
            description: "Notes",
            installed: false,
            origin: {
              kind: "registry",
              url: "https://registry.example",
              ref: "psx:https://registry.example",
              path: "",
            },
            registry: { url: "https://registry.example", extensionId: "alice.notes" },
          }}
          metadata={{ ...metadata, publishedAt }}
          contributionsError={contributionsError}
          releaseUnavailable={releaseUnavailable}
          loadingContributions={false}
          onInstall={() => {}}
        />
      </ChakraProvider>,
    );
  const dated = render("2026-12-04T12:00:00.000Z");
  const day = new Date("2026-12-04T12:00:00.000Z").toLocaleDateString("en", { dateStyle: "medium" });
  expect(dated).toContain("v1.1.0");
  const info = dated.match(/<dl\b.*?<\/dl>/s)?.[0];
  expect(info).toContain(">Author</dt>");
  expect(info).toContain(">Released</dt>");
  expect(info).toContain(`>${day}</time>`);
  const undated = render();
  expect(undated).toContain("v1.1.0");
  expect(undated).not.toContain("extension-released");
  // A failed refresh keeps the cached metadata, but PSX could not confirm the release.
  expect(render("2026-12-04T12:00:00.000Z", "PSX is unavailable.")).not.toContain("extension-released");
  expect(render("2026-12-04T12:00:00.000Z", undefined, true)).not.toContain("extension-released");
});
