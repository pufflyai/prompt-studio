import { expect, test } from "bun:test";
import type { MarketplaceExtension, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { ExtensionActionButton } from "./extension-action-button";
import type { ExtensionActionState } from "./extension-action-feedback";
import type { ExtensionUpgradeBatch } from "./extension-actions";
import { ExtensionDetailControls } from "./extension-detail-controls";
import { ExtensionsPanelView } from "./extensions-panel-view";

test("installed extensions expose author and scope independently", () => {
  const extension: ProjectExtensionInstance = {
    id: "local-copy",
    projectId: "project",
    extensionId: "example.tool",
    installedExtensionId: "source",
    installName: "tool",
    name: "tool",
    displayName: "Local public tool",
    sourcePath: "/source",
    scope: "repo",
    status: "loaded",
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
    ownership: "mine",
    visibility: "public",
    author: { kind: "self" },
  };
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionsPanelView
        extensions={[extension]}
        marketplace={[]}
        diagnostics={[]}
        filters={{ search: "" }}
        onFiltersChange={() => {}}
      />
    </ChakraProvider>,
  );
  expect(markup.includes('data-extension-author="me"')).toBe(true);
  expect(markup.includes('data-extension-scope="repo"')).toBe(true);
  expect(markup.indexOf('data-testid="extensions-group-enabled"')).toBeLessThan(
    markup.indexOf('data-testid="extension-entry"'),
  );
});

test("installed and available extensions are listed alphabetically by display name", () => {
  const installedExtension = (id: string, displayName: string): ProjectExtensionInstance => ({
    id,
    projectId: "project-1",
    extensionId: `example.${id}`,
    installedExtensionId: `installed-${id}`,
    installName: id,
    name: id,
    displayName,
    sourcePath: `/extensions/${id}`,
    scope: "global",
    status: "loaded",
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
  });
  const availableExtension = (installName: string, displayName: string): MarketplaceExtension<true> => ({
    installName,
    displayName,
    description: `${displayName} description`,
    installed: false,
    origin: { kind: "git", url: "https://example.com/extensions", path: installName, ref: "main" },
  });

  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionsPanelView
        extensions={[
          installedExtension("zebra", "Zebra tools"),
          installedExtension("alpha", "Alpha tools"),
          installedExtension("banana", "banana tools"),
        ]}
        marketplace={[
          availableExtension("marketplace-zebra", "Zebra marketplace"),
          availableExtension("marketplace-alpha", "Alpha marketplace"),
          availableExtension("marketplace-banana", "banana marketplace"),
        ]}
        diagnostics={[]}
      />
    </ChakraProvider>,
  );

  const orderedNames = [
    "Alpha tools",
    "banana tools",
    "Zebra tools",
    "Alpha marketplace",
    "banana marketplace",
    "Zebra marketplace",
  ].map((name) => html.indexOf(name));

  expect(orderedNames.every((index) => index >= 0)).toBe(true);
  expect([...orderedNames].sort((a, b) => a - b)).toEqual(orderedNames);
});

const groupedExtension = (
  id: string,
  enabled: boolean,
  scope: "repo" | "global",
  firstParty: boolean,
): ProjectExtensionInstance => ({
  id,
  enabled,
  scope,
  author: firstParty ? { kind: "publisher", publisher: "pstdio" } : { kind: "self" },
  projectId: "project",
  extensionId: `example.${id}`,
  installedExtensionId: id,
  installName: id,
  name: id,
  displayName: id,
  sourcePath: "/source",
  status: enabled ? "loaded" : "disabled",
  config: {},
  canUpgrade: false,
  updateAvailable: false,
});

test("team requirements disable the project switch while a shared source preserves a personal switch", () => {
  const required = {
    ...groupedExtension("a-required", true, "global", false),
    choiceRestriction: "team-managed" as const,
    sourceRestriction: "team-managed" as const,
  };
  const personal = {
    ...groupedExtension("b-personal", true, "global", false),
    sourceRestriction: "team-managed" as const,
  };
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionsPanelView extensions={[required, personal]} marketplace={[]} diagnostics={[]} />
    </ChakraProvider>,
  );
  const switches = [...markup.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map(([tag]) => tag);
  expect(switches).toHaveLength(2);
  expect(switches[0]).toContain("disabled");
  expect(switches[1]).not.toContain("disabled");
  for (const extension of [required, personal]) {
    const detail = renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ExtensionDetailControls
          extension={extension}
          changing={false}
          showReload
          onReload={() => {}}
          onUpgrade={() => {}}
          onToggle={() => {}}
        />
      </ChakraProvider>,
    );
    const reload = detail.match(/<button\b[^>]*data-testid="extension-reload"[^>]*>/)?.[0];
    expect(reload).toContain("disabled");
  }
});

test.each([
  { name: "one update", count: 1, paused: 0, visible: false },
  { name: "all updates paused", count: 2, paused: 2, visible: false },
  { name: "one runnable update", count: 2, paused: 1, visible: false },
  { name: "multiple runnable updates", count: 3, paused: 1, visible: true },
])("Upgrade all visibility with $name", ({ count, paused, visible }) => {
  const extensions = Array.from({ length: count }, (_, index) => ({
    ...groupedExtension(`tool-${index}`, true, "global", true),
    canUpgrade: true,
    updateAvailable: true,
  }));
  const actionStates: Record<string, ExtensionActionState> = Object.fromEntries(
    extensions.slice(0, paused).map(({ id }) => [id, { status: "error", label: "Update paused", needsReview: true }]),
  );
  const batch: ExtensionUpgradeBatch | undefined = paused
    ? { ids: extensions.map(({ id }) => id), completed: count, failed: 0, reviewRequired: paused, running: false }
    : undefined;
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionsPanelView
        extensions={extensions}
        actionStates={actionStates}
        batch={batch}
        marketplace={[]}
        diagnostics={[]}
      />
    </ChakraProvider>,
  );
  expect(markup.includes('data-testid="extensions-upgrade-all"')).toBe(visible);
});

test.each(["running", "queued"] as const)("does not count an individual %s update toward Upgrade all", (status) => {
  const extensions = ["one", "two"].map((id) => ({
    ...groupedExtension(id, true, "global", true),
    canUpgrade: true,
    updateAvailable: true,
  }));
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionsPanelView
        extensions={extensions}
        actionStates={{ one: { status, label: "Upgrading" } }}
        marketplace={[]}
        diagnostics={[]}
      />
    </ChakraProvider>,
  );
  expect(markup).not.toContain('data-testid="extensions-upgrade-all"');
});

test("groups enabled before other installed extensions and searches across authors and scopes", () => {
  const extensions = [
    groupedExtension("z-personal-project", true, "repo", false),
    groupedExtension("a-publisher-project", false, "repo", true),
    groupedExtension("personal-global", false, "global", false),
    groupedExtension("publisher-global", true, "global", true),
  ];
  const render = (search = "") =>
    renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ExtensionsPanelView
          extensions={extensions}
          marketplace={[]}
          diagnostics={[]}
          filters={{ search }}
          onFiltersChange={() => {}}
        />
      </ChakraProvider>,
    );
  const ids = (html: string) => [...html.matchAll(/data-extension-id="([^"]+)"/g)].map((match) => match[1]);
  const all = render();
  expect(ids(all)).toEqual(["publisher-global", "z-personal-project", "a-publisher-project", "personal-global"]);
  expect(all.indexOf('data-testid="extensions-group-enabled"')).toBeLessThan(
    all.indexOf('data-testid="extensions-group-installed"'),
  );
  expect(ids(render("personal"))).toEqual(["z-personal-project", "personal-global"]);
  expect(ids(render("PUBLISHER"))).toEqual(["publisher-global", "a-publisher-project"]);
  expect(ids(render("absent"))).toEqual([]);
});

test.each([false, true])("shows conflict controls only with a confirmed edit (%s)", (localEditsConfirmed) => {
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionActionButton
        action={{ status: "error", label: "Update paused", needsReview: true, localEditsConfirmed }}
        onRetry={() => {}}
      >
        Upgrade
      </ExtensionActionButton>
    </ChakraProvider>,
  );
  expect(markup.includes('data-testid="extension-upgrade-conflict"')).toBe(localEditsConfirmed);
  expect(markup.includes("Choose version")).toBe(!localEditsConfirmed);
});

test("hides packs from installed and available rows, search and bulk upgrades", () => {
  const extensionPack = ["example.notes"];
  const available = {
    installName: "zeta",
    displayName: "Zeta tool",
    description: "",
    installed: false,
    origin: { kind: "git" as const, url: "https://example.com/tools", path: "tools", ref: "main" },
  };
  const panel = (search: string) =>
    renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ExtensionsPanelView
          extensions={[
            groupedExtension("notes", true, "global", false),
            { ...groupedExtension("empty-kit", true, "global", false), extensionPack: [] },
            {
              ...groupedExtension("alpha-kit", true, "global", false),
              canUpgrade: true,
              updateAvailable: true,
              extensionPack,
            },
            {
              ...groupedExtension("beta-kit", false, "global", false),
              canUpgrade: true,
              updateAvailable: true,
              extensionPack,
            },
          ]}
          marketplace={[available, { ...available, installName: "kit", displayName: "Available kit", extensionPack }]}
          diagnostics={[]}
          filters={{ search }}
        />
      </ChakraProvider>,
    );
  const all = panel("");
  expect(all).toContain(">notes<");
  expect(all).toContain(">Zeta tool<");
  expect(all).not.toContain("empty-kit");
  expect(all).not.toContain("alpha-kit");
  expect(all).not.toContain("beta-kit");
  expect(all).not.toContain("Available kit");
  expect(all).not.toContain("extensions-upgrade-all");
  expect(panel("Zeta")).not.toContain("extensions-empty");
  expect(panel("kit")).toContain("extensions-empty");
});

test("the list keeps the enabled published copy and a separate checkout after repeated upgrades", () => {
  const copy = (id: string, enabled: boolean, lastLoadedAt: string) => ({
    ...groupedExtension(id, enabled, "global", true),
    extensionId: "example.tool",
    displayName: "Tool",
    installName: `published-${crypto.randomUUID()}`,
    lastLoadedAt,
    instanceUpdatedAt: lastLoadedAt,
    canUpgrade: true,
  });
  const active = copy("active", true, "2026-12-16T00:00:00Z");
  const newer = copy("newer", false, "2026-12-17T00:00:00Z");
  const older = copy("older", false, "2026-12-11T00:00:00Z");
  const checkout = { ...groupedExtension("checkout", false, "repo", false), extensionId: active.extensionId };
  const disabled = (copy: typeof older) => ({
    ...copy,
    instanceCreatedAt: copy.lastLoadedAt,
    instanceUpdatedAt: "2026-12-19T00:00:00Z",
  });
  const rows = (extensions: ProjectExtensionInstance[]) => {
    const html = renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ExtensionsPanelView extensions={extensions} marketplace={[]} diagnostics={[]} />
      </ChakraProvider>,
    );
    return Array.from(html.matchAll(/data-extension-id="([^"]+)"/g), (match) => match[1]).sort();
  };
  expect(rows([older, active, newer, checkout])).toEqual(["active", "checkout"]);
  const local = { ...checkout, enabled: true };
  expect(rows([disabled(older), disabled(newer), local])).toEqual(["checkout", "newer"]);
  expect(rows([disabled(newer), disabled(older), local])).toEqual(["checkout", "newer"]);
  const original = { ...older, visibility: "public" as const, installName: active.extensionId };
  expect(rows([original, active, checkout])).toEqual(["active", "checkout"]);
  expect(rows([{ ...original, installName: original.name }, active])).toEqual(["active"]);
  expect(rows([{ ...original, installName: "custom" }, active])).toEqual(["active", "older"]);
  expect(rows([older, { ...active, updateAvailable: true }, newer])).toEqual(["active"]);
  expect(rows([active, { ...older, updateAvailable: true }])).toEqual(["active", "older"]);
  expect(
    rows([older, { ...active, enabled: false, instanceUpdatedAt: "2026-12-18T00:00:00Z" }, newer, checkout]),
  ).toEqual(["active", "checkout"]);
});
