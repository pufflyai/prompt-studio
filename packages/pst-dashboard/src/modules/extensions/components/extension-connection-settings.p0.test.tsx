import { expect, test } from "bun:test";
import type { SavedExtensionSignIn } from "@pstdio/sdk/api";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { ExtensionOAuthConnectionControls } from "./extension-oauth-connection-controls";
import "@/i18n/config";
import { type ConnectionDefinition, getExtensionConnectionOperations } from "../data/use-extension-connections";
import { ExtensionConnectionSettings } from "./extension-connection-settings";

const definition: ConnectionDefinition = {
  id: "fixture.connection.analytics",
  localId: "analytics",
  extensionId: "fixture",
  label: "Analytics",
  authType: "bearer",
  supportsCheck: false,
};

const renderConnection = (
  connection: ConnectionDefinition,
  configured: boolean,
  savedSignIns?: SavedExtensionSignIn[],
  storedBaseUrl = connection.baseUrl,
) => {
  const client = new QueryClient();
  const projectId = "fixture-project";
  client.setQueryData(["extension-connections", getExtensionConnectionOperations().authority(), projectId], {
    connections: configured
      ? [{ extensionId: connection.extensionId, connectionId: connection.localId, configured, baseUrl: storedBaseUrl }]
      : [],
    savedSignIns,
  });
  if (connection.authType === "oauth") {
    client.setQueryData(
      [
        "extension-oauth-status",
        getExtensionConnectionOperations().authority(),
        projectId,
        connection.extensionId,
        connection.localId,
      ],
      { status: configured ? "connected" : "disconnected" },
    );
  }
  return renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <QueryClientProvider client={client}>
        <ExtensionConnectionSettings projectId={projectId} definitions={[connection]} />
      </QueryClientProvider>
    </ChakraProvider>,
  );
};

test("a fixed endpoint shows only the token input and masks a saved token", () => {
  const fixed = { ...definition, baseUrl: "https://analytics.example.test" };
  const saved = renderConnection(fixed, true);
  expect(saved).toContain(">API token<");
  expect(saved).toContain('placeholder="****"');
  expect(saved).toMatch(/<input[^>]*type="password"[^>]*value=""/);
  expect(saved).not.toContain('placeholder="https://"');
  expect(renderConnection(fixed, false)).not.toContain('placeholder="****"');
  expect(renderConnection(definition, true)).toContain('placeholder="https://"');
});

test("old fixed-endpoint sign-ins remain individually revocable", () => {
  const fixed = { ...definition, baseUrl: "https://analytics.example.test" };
  const previous = { extensionId: fixed.extensionId, connectionId: fixed.localId, signInScope: "shared" as const };
  const view = renderConnection(fixed, false, [
    { ...previous, origin: "https://former.example.test" },
    { ...previous, origin: "https://older.example.test" },
    { ...previous, connectionId: "unrelated", origin: "https://unrelated.example.test" },
  ]);
  expect(view).toContain("https://former.example.test");
  expect(view).toContain("https://older.example.test");
  expect(view.match(/Revoke shared sign-in/g)).toHaveLength(2);
  expect(view).not.toContain("https://unrelated.example.test");
});

test("a cached old-origin connection is disconnected and removable after a reload", () => {
  const fixed = { ...definition, baseUrl: "https://analytics.example.test" };
  const view = renderConnection(fixed, true, undefined, "https://former.example.test/");
  expect(view).not.toContain('placeholder="****"');
  expect(view).toContain("Disconnect project");
});

test("a browser connection offers the provider action without a password field", () => {
  const oauth = { ...definition, authType: "oauth" as const };
  const saved = renderConnection(oauth, true);
  expect(saved).toContain("Disconnect");
  expect(saved).not.toMatch(/<input[^>]*type="password"/);
  expect(renderConnection(oauth, false)).toContain("Connect");
});

test("a disconnected project can still revoke its saved service sign-in", () => {
  const view = renderConnection(definition, false, [
    {
      extensionId: definition.extensionId,
      connectionId: definition.localId,
      signInScope: "shared",
      origin: "https://reports.example.test",
    },
  ]);
  expect(view).toContain("https://reports.example.test");
  expect(view).toContain("Revoke shared sign-in");
});

test("the device code and sign-in link only appear during device authorization", () => {
  const render = (status: "authorizing" | "connected") =>
    renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ExtensionOAuthConnectionControls
          status={status}
          label="Example"
          authorizationUrl="https://login.example/device"
          userCode="TEST-CODE"
          setupUrl="https://login.example/configure"
          onConnect={() => {}}
          onDisconnect={() => {}}
        />
      </ChakraProvider>,
    );
  const prompt = render("authorizing");
  expect(prompt).toContain("TEST-CODE");
  expect(prompt).toContain("https://login.example/device");
  expect(prompt).toContain("Copy code");
  const connected = render("connected");
  expect(connected).not.toContain("TEST-CODE");
  expect(connected).not.toContain("https://login.example/device");
  expect(connected).toContain("https://login.example/configure");
});
