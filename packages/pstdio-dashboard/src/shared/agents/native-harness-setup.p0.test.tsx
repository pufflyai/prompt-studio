import { expect, test } from "bun:test";
import { createWorkbench } from "@pstdio/workbench";
import type { NativeChatHostProps } from "@pstdio/workbench/extensions";
import { WorkbenchThemeProvider } from "@pstdio/workbench/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/config";
import { useNativeHarnessAccount } from "./use-native-harness-account";

const setup = (
  initializing: boolean,
  agents: unknown[] = [],
  value?: { harnessId: string },
  state?: { streaming?: boolean; refreshing?: boolean },
) => {
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const queryKey = ["agents-info", "p"];
  queries.setQueryData(queryKey, agents);
  if (state?.refreshing) queries.getQueryCache().find({ queryKey })?.setState({ fetchStatus: "fetching" });
  const Notice = () => {
    const account = useNativeHarnessAccount({
      workbench: createWorkbench(),
      projectId: "p",
      binding: { controlId: "provider" },
      value,
      session: {} as NativeChatHostProps["session"],
      initializing,
      streaming: state?.streaming,
    });
    return (
      <>
        {account?.setup}
        {account?.notice}
      </>
    );
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={queries}>
      <I18nextProvider i18n={i18n}>
        <WorkbenchThemeProvider>
          <Notice />
        </WorkbenchThemeProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
};

const unavailable = (html: string) => html.includes(i18n.t("harnessAccount.noHarnessTitle", { ns: "projects" }));

test("new chat suppresses unavailable feedback until draft hydration and harness selection settle", () => {
  expect(unavailable(setup(true))).toBe(false);
  expect(
    unavailable(
      setup(false, [{ id: "installed", name: "Installed", availability: { type: "INSTALLED" }, supportsModels: true }]),
    ),
  ).toBe(false);
  expect(unavailable(setup(false))).toBe(true);
  expect(unavailable(setup(false, [], { harnessId: "removed" }))).toBe(true);
});

test("an active response stays clear of missing-harness setup after a catalog refresh", () => {
  expect(unavailable(setup(false, [], { harnessId: "claude" }, { streaming: true }))).toBe(false);
});

test("a failed availability probe does not tell users to enable a registered harness", () => {
  const claude = {
    id: "claude",
    name: "Claude",
    availability: { type: "NOT_FOUND", reason: "The availability check took too long." },
    supportsModels: true,
  };
  expect(unavailable(setup(false, [claude], { harnessId: claude.id }))).toBe(false);
});

test("a cached empty catalog is not treated as missing while a new check is in flight", () => {
  expect(unavailable(setup(false, [], undefined, { refreshing: true }))).toBe(false);
});
