import { expect, spyOn, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import "@/i18n/config";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getExtensionConnectionOperations } from "../data/use-extension-connections";
import * as controlsModule from "./extension-oauth-connection-controls";
import { ExtensionOAuthConnectionRow } from "./extension-oauth-connection-row";

test("device prompts survive failed cancellation but disappear when another tab replaces the attempt", async () => {
  const api = getRuntimeApiClient(getRuntimeCollections()).extensions;
  const client = new QueryClient();
  const authority = getExtensionConnectionOperations().authority();
  const definition = {
    extensionId: "fixture",
    id: "fixture.connection.analytics",
    localId: "analytics",
    label: "Analytics",
    authType: "oauth" as const,
    supportsCheck: false,
  };
  const address = ["extension-oauth-status", authority, "project", definition.extensionId, definition.localId];
  const prompt = {
    authorizationUrl: "https://example.test/device",
    userCode: "TEST-CODE",
    attemptId: crypto.randomUUID(),
  };
  let attemptId = prompt.attemptId;
  const start = spyOn(api, "startConnectionOAuth").mockResolvedValue(prompt);
  const status = spyOn(api, "connectionOAuthStatus").mockImplementation(async () => ({
    status: "authorizing",
    attemptId,
  }));
  const cancel = spyOn(api, "disconnectConnectionOAuth").mockRejectedValue(new Error("Offline"));
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer!: ReactTestRenderer;
  // The copy control uses a browser portal. Exercise the row up to its controls boundary.
  const view = spyOn(controlsModule, "ExtensionOAuthConnectionControls").mockReturnValue(<div />);
  const controls = () => view.mock.calls.at(-1)![0];
  try {
    await act(async () => {
      renderer = create(
        <ChakraProvider value={psTheme}>
          <QueryClientProvider client={client}>
            <ExtensionOAuthConnectionRow projectId="project" authority={authority} definition={definition} />
          </QueryClientProvider>
        </ChakraProvider>,
      );
    });
    await act(async () => controls().onConnect());
    expect(controls().userCode).toBe(prompt.userCode);
    await act(async () => controls().onDisconnect());
    expect(controls().error).toBeTruthy();
    expect(controls().userCode).toBe(prompt.userCode);
    expect(controls().authorizationUrl).toBe(prompt.authorizationUrl);
    attemptId = crypto.randomUUID();
    await act(async () => {
      await client.refetchQueries({ queryKey: address });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(controls().status).toBe("authorizing");
    expect(controls().userCode).toBeUndefined();
    expect(controls().authorizationUrl).toBeUndefined();
  } finally {
    await act(async () => renderer?.unmount());
    client.clear();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    view.mockRestore();
    start.mockRestore();
    status.mockRestore();
    cancel.mockRestore();
  }
});
