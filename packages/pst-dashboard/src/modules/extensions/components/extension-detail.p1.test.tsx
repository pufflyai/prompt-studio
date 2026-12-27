import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { ExtensionDetail } from "./extension-detail";

test("detail keeps source warnings visible alongside a webview failure", () => {
  const sourcePath = "/repo/.pstdio/extensions/lab";
  const noop = () => {};
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ExtensionDetail
        metadata={undefined}
        registry={{ url: "https://registry.example", extensionId: "pstdio.lab" }}
        extension={{
          id: "lab",
          projectId: "project",
          extensionId: "pstdio.lab",
          installedExtensionId: "source",
          installName: "lab",
          name: "lab",
          displayName: "Lab",
          sourcePath,
          processEnvironment: ["LAB_ENDPOINT"],
          scope: "repo",
          status: "error",
          enabled: true,
          config: {},
          canUpgrade: false,
          updateAvailable: false,
          lastError: { code: "extension_webview_build_failed", message: "Broken page" },
        }}
        diagnostics={[
          {
            extensionId: "pstdio.lab",
            severity: "warning",
            code: "extension_import_failed",
            message: "Missing demo-dep",
            metadata: { liveSourcePath: sourcePath },
          },
        ]}
        onToggle={noop}
        onReload={noop}
        onUpgrade={noop}
        onUninstall={noop}
      />
    </ChakraProvider>,
  );
  expect(markup.match(/Missing demo-dep/g)).toHaveLength(1);
  expect(markup).toContain("Broken page");
  expect(markup).toContain("LAB_ENDPOINT");
  expect(markup).not.toContain("registry.example");
});

test("the header dates the shown registry version and leaves undated sources blank", () => {
  const noop = () => {};
  const render = (releasedAt?: string) =>
    renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ExtensionDetail
          metadata={undefined}
          releasedAt={releasedAt}
          extension={{
            id: "notes",
            projectId: "project",
            extensionId: "alice.notes",
            installedExtensionId: "source",
            installName: "notes",
            name: "notes",
            displayName: "Notes",
            version: "1.0.0",
            visibility: "public",
            sourcePath: "/home/user/.pstdio/extensions/alice.notes",
            scope: "global",
            status: "loaded",
            enabled: true,
            config: {},
            canUpgrade: false,
            updateAvailable: false,
          }}
          diagnostics={[]}
          onToggle={noop}
          onReload={noop}
          onUpgrade={noop}
          onUninstall={noop}
        />
      </ChakraProvider>,
    );
  const dated = render("2026-12-03T12:00:00.000Z");
  expect(dated).toContain('<time dateTime="2026-12-03T12:00:00.000Z" data-testid="extension-released">');
  const day = new Date("2026-12-03T12:00:00.000Z").toLocaleDateString("en", { dateStyle: "medium" });
  expect(dated).toContain(`Released ${day}`);
  expect(render()).not.toContain("extension-released");
});
