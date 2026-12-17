import { expect, spyOn, test } from "bun:test";
import { Input } from "@chakra-ui/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import i18n from "@/i18n/config";
import { getApiClient } from "@/lib/api";
import { SettingsCredentials } from "./settings-credentials";

test.each(["outage", "rejected", "stale"])("credential saves stop before apply on a %s response", async (scenario) => {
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
  if (scenario === "stale") grant.mockResolvedValueOnce({ ...permission, sourceIdentity: "new", stale: true });
  if (scenario === "outage") get.mockRejectedValueOnce(new Error("offline"));
  let draft: { save(): Promise<unknown> } | undefined;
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
      await expect(draft!.save()).rejects.toThrow(
        scenario === "stale"
          ? i18n.t("projects:projectSettings.extensionsPanel.credentials.actionFailed")
          : "source changed",
      );
    });
    if (scenario === "outage") {
      await act(async () => {
        await Bun.sleep(10);
      });
      expect(tree!.root.findAllByType(Input)).toHaveLength(1);
      expect(tree!.root.findByProps({ role: "alert" })).toBeDefined();
      expect(tree!.root.findByType(Input).props.disabled).toBe(false);
      await expect(draft!.save()).rejects.toThrow();
      expect(grant).toHaveBeenCalledTimes(1);
      await act(async () => {
        await client.refetchQueries({ queryKey: key });
      });
    }
    expect(client.getQueryData(key)).toMatchObject({ sourceIdentity: "new" });
  } finally {
    await act(async () => tree?.unmount());
    get.mockRestore();
    grant.mockRestore();
    client.clear();
  }
});

test("a removed field cannot bring back a pending deletion when it reappears", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["extension-process-environment", "project", "test.tool"], {
    projectId: "project",
    extensionId: "test.tool",
    sourceIdentity: "same",
    requested: ["BOT", "APP"],
    storedNames: ["BOT"],
    granted: ["BOT", "APP"],
    stale: false,
  });
  const onDraft = () => {};
  const form = (labels: Record<string, string>) => (
    <ChakraProvider value={psTheme}>
      <QueryClientProvider client={client}>
        <SettingsCredentials
          projectId="project"
          extensionId="test.tool"
          labels={labels}
          disabled={false}
          onDraft={onDraft}
        />
      </QueryClientProvider>
    </ChakraProvider>
  );
  const both = { BOT: "Bot token", APP: "App token" };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(form(both));
    });
    const field = () => tree!.root.findAllByType(Input)[1]!;
    expect(field().props.placeholder).toBe("Use server value");
    await act(async () => tree!.root.findByProps({ "aria-label": "Remove App token" }).props.onClick());
    expect(field().props.disabled).toBe(true);
    await act(async () => tree!.update(form({ BOT: "Bot token" })));
    await act(async () => tree!.update(form(both)));
    expect(field().props.disabled).toBe(false);
  } finally {
    await act(async () => tree?.unmount());
    client.clear();
  }
});
