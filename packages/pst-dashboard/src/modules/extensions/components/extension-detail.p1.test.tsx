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
