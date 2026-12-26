import { expect, test } from "bun:test";
import type { ExtensionConnectionRecord, SavedExtensionSignIn } from "@pstdio/sdk/api";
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
  lastCheck: ExtensionConnectionRecord["lastCheck"] = null,
) => {
  const client = new QueryClient();
  const projectId = "fixture-project";
  client.setQueryData(["extension-connections", getExtensionConnectionOperations().authority(), projectId], {
    connections: configured
      ? [
          {
            extensionId: connection.extensionId,
            connectionId: connection.localId,
            configured,
            baseUrl: storedBaseUrl,
            lastCheck,
          },
        ]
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

test("a service shows its state and one next step until someone chooses to connect", () => {
  const view = renderConnection(definition, false);
  expect(view).toContain("Not connected");
  expect(view.match(/>Connect</g)).toHaveLength(1);
  expect(view).not.toContain("<input");
  expect(view).not.toContain("Analytics options");
});

test("the last request decides what a saved credential still needs", () => {
  const check = { error: null, checkedAt: "2026-12-25T08:00:00.000Z" };
  const render = (lastCheck: ExtensionConnectionRecord["lastCheck"]) =>
    renderConnection(
      { ...definition, supportsCheck: true },
      true,
      undefined,
      "https://analytics.example.test",
      lastCheck,
    );
  expect(render({ ...check, ok: true, status: 200 })).toContain(">Connected<");
  expect(render(null)).toContain(">Saved<");
  const refused = render({ ...check, ok: false, status: 401 });
  expect(refused).toContain("Needs attention");
  expect(refused).toContain(">Reconnect<");
  const unreachable = render({ ...check, ok: false, status: null });
  expect(unreachable).toContain("couldn\u2019t be reached");
  expect(unreachable).toContain(">Retry<");
});

test("a cached old-origin connection is disconnected and removable after a reload", () => {
  const fixed = { ...definition, baseUrl: "https://analytics.example.test" };
  const view = renderConnection(fixed, true, undefined, "https://former.example.test/");
  expect(view).toContain("Not connected");
  expect(view).toContain("Analytics options");
});

test("a browser connection offers the provider action without a password field", () => {
  const oauth = { ...definition, authType: "oauth" as const };
  const saved = renderConnection(oauth, true);
  expect(saved).toContain(">Connected<");
  expect(saved).toContain("Analytics options");
  expect(saved).not.toContain("<input");
  expect(renderConnection(oauth, false)).toContain(">Connect<");
});

test("a disconnected project can still remove its saved service sign-in", () => {
  const signIn = {
    extensionId: definition.extensionId,
    connectionId: definition.localId,
    signInScope: "shared" as const,
    origin: "https://reports.example.test",
  };
  expect(renderConnection(definition, false, [signIn])).toContain("Analytics options");
  expect(renderConnection(definition, false, [{ ...signIn, connectionId: "unrelated" }])).not.toContain(
    "Analytics options",
  );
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
  expect(prompt).toContain("https://login.example/configure");
  const connected = render("connected");
  expect(connected).not.toContain("TEST-CODE");
  expect(connected).not.toContain("https://login.example/device");
  expect(connected).toContain("Example options");
});
