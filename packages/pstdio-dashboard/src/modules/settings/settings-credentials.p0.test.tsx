import { expect, spyOn, test } from "bun:test";
import { Input } from "@chakra-ui/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { getApiClient } from "@/lib/api";
import { SettingsCredentials } from "./settings-credentials";

test("a rejected grant refreshes the source before another credential save", async () => {
  const api = getApiClient().extensions.processEnvironment;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const key = ["extension-process-environment", "project", "test.tool"];
  const permission = {
    projectId: "project",
    extensionId: "test.tool",
    sourceIdentity: "old",
    requested: ["TEST_TOKEN"],
    storedNames: [],
    granted: [],
    stale: false,
  };
  client.setQueryData(key, permission);
  const grant = spyOn(api, "grant").mockRejectedValue(new Error("source changed"));
  const get = spyOn(api, "get").mockResolvedValue({ ...permission, sourceIdentity: "new" });
  let draft: { save(): Promise<void> } | undefined;
  const input = { value: "" };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(
        <ChakraProvider value={psTheme}>
          <QueryClientProvider client={client}>
            <SettingsCredentials
              projectId="project"
              extensionId="test.tool"
              labels={{ TEST_TOKEN: "Token" }}
              disabled={false}
              onDraft={(value) => {
                draft = value;
              }}
            />
          </QueryClientProvider>
        </ChakraProvider>,
      );
    });
    tree!.root.findByType(Input).props.ref(input);
    input.value = "synthetic";
    await act(async () => tree!.root.findByType("input").props.onChange());
    await act(async () => {
      await expect(draft!.save()).rejects.toThrow("source changed");
    });
    expect(client.getQueryData(key)).toMatchObject({ sourceIdentity: "new" });
  } finally {
    await act(async () => tree?.unmount());
    get.mockRestore();
    grant.mockRestore();
    client.clear();
  }
});
