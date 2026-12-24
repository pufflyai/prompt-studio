import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { prerender } from "react-dom/static";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/config";
import {
  emptyWorkbenchExtensionMetadata,
  type NativeChatHostProps,
  registerWorkbenchExtensionContributions,
} from "@/workbench/public/extensions";
import { createWorkbench } from "@/workbench/public/index";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import { HarnessAuthenticationRefreshError } from "./harness-authentication-refresh";
import { useNativeHarnessAccount } from "./use-native-harness-account";

const renderAccount = async (
  status: "signed_out" | "signed_in" | "checking" | "error" | "refresh_failed" | "refresh_failing",
  history = false,
  supportsModels = false,
  successAt = 1_000,
) => {
  // Render the failed check as the mounted chat sees it, not the retry a fresh mount starts.
  const queries = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  queries.setQueryData(
    ["agents-info", "p"],
    [{ id: "agent", name: "Claude Code", availability: { type: "INSTALLED" }, supportsModels }],
  );
  const key = ["harness-authentication", "p", "agent", undefined];
  const refreshing = status === "refresh_failed" || status === "refresh_failing";
  if (status === "signed_out" || status === "signed_in" || refreshing)
    queries.setQueryData(key, { status: refreshing ? "signed_in" : status }, { updatedAt: successAt });
  if (status === "error" || refreshing) {
    queries.getQueryCache().build(queries, { queryKey: key });
    queries
      .getQueryCache()
      .find({ queryKey: key })!
      .setState({
        status: "error",
        error: refreshing
          ? new HarnessAuthenticationRefreshError(
              new Error("Unavailable"),
              status === "refresh_failing" ? 1_000 : 16_000,
            )
          : new Error("Unavailable"),
        errorUpdatedAt: status === "refresh_failing" ? 61_000 : 16_000,
      });
  }
  const workbench = createWorkbench();
  let session!: NativeChatHostProps["session"];
  let account!: ReturnType<typeof useNativeHarnessAccount>;
  let panel!: ReactElement<{ messages: unknown[] }>;
  const Host = ({ children, values }: NativeChatHostProps) => {
    account = useNativeHarnessAccount({
      workbench,
      projectId: "p",
      session,
      binding: { controlId: "provider" },
      value: values.provider,
      initializing: false,
    });
    panel = children({ account }) as typeof panel;
    return panel;
  };
  const viewId = "fixture.auth.view.chat";
  const registration = registerWorkbenchExtensionContributions({
    workbench,
    projectId: "p",
    executeCommand: async () => ({}),
    createChatHost: () => Host,
    metadata: {
      ...emptyWorkbenchExtensionMetadata,
      views: [
        {
          id: viewId,
          localId: "chat",
          extensionId: "fixture.auth",
          title: "Chat",
          body: {
            kind: "chat",
            draftKey: "auth",
            queryHandlerId: "query",
            actionHandlerId: "act",
            initial: {
              nativeHarnessAccount: { controlId: "provider" },
              values: { provider: { harnessId: "agent" } },
              messages: history
                ? [{ id: "reply", role: "assistant", parts: [{ type: "text", text: "Retained history" }] }]
                : [],
            },
          },
        },
      ],
    },
  });
  const body = workbench.views.getView(viewId)!.body;
  if (body.kind !== "react") throw new Error("Expected native chat view");
  const view = body.render({
    workbench,
    instance: { instanceId: "main", panelId: viewId, closable: true },
    panel: { id: viewId, title: "Chat", region: "main", rendererId: viewId },
    refresh: () => {},
  }) as ReactElement<NativeChatHostProps>;
  session = view.props.session;
  const release = session.retain();
  await new Promise<void>((resolve) => {
    if (!session.getSnapshot().initializing) resolve();
    else {
      const off = session.subscribe(() => {
        if (!session.getSnapshot().initializing) {
          off();
          resolve();
        }
      });
    }
  });
  // Chat loads on demand. Wait for the real composer inside Suspense before checking authentication.
  const { prelude } = await prerender(
    <QueryClientProvider client={queries}>
      <I18nextProvider i18n={i18n}>
        <WorkbenchThemeProvider>{view}</WorkbenchThemeProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
  const html = await new Response(prelude).text();
  release();
  registration.dispose();
  workbench.dispose();
  queries.clear();
  return { html, account, panel };
};
test("signed-out account replaces normal empty content with one setup surface while retaining the composer", async () => {
  const { html, account } = await renderAccount("signed_out");
  expect(html.includes("Sign in to Claude Code")).toBe(true);
  expect(html.includes("No messages yet")).toBe(false);
  expect(html.includes('data-testid="content-editable"')).toBe(true);
  expect(account?.blocked).toBe(true);
});
test("authentication discovery keeps normal empty content quietly without enabling submission", async () => {
  const { html, account } = await renderAccount("checking");
  expect(html.includes("Checking harness authentication")).toBe(false);
  expect(html.includes("No messages yet")).toBe(true);
  expect(account?.blocked).toBe(true);
});
test("setup stays alongside existing history and errors keep Retry; signed-in empty state remains normal", async () => {
  const history = await renderAccount("signed_out", true);
  expect(history.panel.props.messages).toMatchObject([{ id: "reply" }]);
  expect(history.html.match(/Sign in to Claude Code/g)).toHaveLength(1);
  const error = await renderAccount("error");
  expect(error.html.includes("Could not check harness authentication.")).toBe(true);
  expect(error.html.includes(">Retry<")).toBe(true);
  expect(error.html.includes('aria-label="Copy error message"')).toBe(true);
  expect(error.html.includes("No messages yet")).toBe(false);
  const ready = await renderAccount("signed_in");
  expect(ready.html.includes("No messages yet")).toBe(true);
  expect(ready.account?.blocked).toBe(false);
});

test("a failed authentication refresh keeps the last signed-in result without an alert", async () => {
  const { html, account } = await renderAccount("refresh_failed");
  expect(html.includes("Could not check harness authentication.")).toBe(false);
  expect(html.includes("No messages yet")).toBe(true);
  expect(account?.blocked).toBe(false);
});

test("an authentication refresh that keeps failing for a minute shows Retry and blocks submission", async () => {
  const { html, account } = await renderAccount("refresh_failing");
  expect(html.includes("Could not check harness authentication.")).toBe(true);
  expect(account?.blocked).toBe(true);
});

test("a signed-in harness awaiting model selection keeps normal empty content while submission stays blocked", async () => {
  const { html, account } = await renderAccount("signed_in", false, true);
  expect(html.includes("No messages yet")).toBe(true);
  expect(html.includes("Checking harness authentication")).toBe(false);
  expect(account?.blocked).toBe(true);
});

test("the first failed authentication refresh after a long idle period keeps chat ready", async () => {
  const { html, account } = await renderAccount("refresh_failed", false, false, -120_000);
  expect(html.includes("Could not check harness authentication.")).toBe(false);
  expect(account?.blocked).toBe(false);
});
