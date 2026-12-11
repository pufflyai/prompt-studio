import { expect, test } from "bun:test";
import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import i18n from "@/i18n";
import { apiClientOptions } from "@/lib/api";
import { getDashboardQueryClient } from "@/lib/query-client";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { releaseRuntimeCollections, retainRuntimeCollections } from "@/lib/sync/collections";
import { useExecuteExtensionCommand } from "../use-project-extensions";
import { useWebviewExtensionReload } from "./use-webview-extension-reload";

test("the banner reloads the failed dependency and allows retry after a refused reload", async () => {
  const projectId = "project";
  const dependency: ProjectExtensionInstance = {
    id: "dependency-instance",
    projectId,
    extensionId: "kito.kito-dev",
    installedExtensionId: "dependency-source",
    installName: "kito-dev",
    name: "kito-dev",
    displayName: "Kito Dev",
    sourcePath: "/sources/kito-dev",
    scope: "repo",
    status: "loaded",
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
  };
  const calls: string[] = [];
  const firstReloadStarted = Promise.withResolvers<void>();
  const finishFirstReload = Promise.withResolvers<void>();
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/execute"))
        return Response.json({
          commandId: "kito.writers.command.runs",
          extensionId: "kito.writers",
          outcome: {
            ok: false,
            status: "error",
            reason: "The extension reported a different definition than when it was loaded. Reload the extension.",
            diagnostics: [
              {
                code: "extension_reload_required",
                extensionId: dependency.extensionId,
                metadata: { instanceId: dependency.id },
                severity: "error",
                message: "Reload required",
              },
            ],
          },
        });
      if (path.endsWith("/reload")) {
        calls.push(path);
        if (calls.length === 1) {
          firstReloadStarted.resolve();
          await finishFirstReload.promise;
        }
        return Response.json(
          calls.length === 1
            ? { ...dependency, status: "error", lastError: { message: "The source could not be loaded." } }
            : dependency,
        );
      }
      return Response.json({ login: null, features: null, cloudProjects: [], cloudProjectsLoaded: true });
    },
  });
  const environment = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __PSTDIO_CONFIG__?: { apiBaseUrl: string };
  };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  const previousConfig = environment.__PSTDIO_CONFIG__;
  const previousLanguage = i18n.language;
  environment.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const connection = apiClientOptions();
  const owner = retainRuntimeCollections(connection);
  const client = getDashboardQueryClient(owner);
  let renderer: ReactTestRenderer | undefined;
  let recovery!: ReturnType<typeof useWebviewExtensionReload>;
  let execute!: ReturnType<typeof useExecuteExtensionCommand>;
  const Capture = ({ extension }: { extension: ProjectExtensionInstance }) => {
    recovery = useWebviewExtensionReload(projectId, [extension]);
    execute = useExecuteExtensionCommand(projectId, () => {}, recovery.requireReload);
    return null;
  };
  const render = (extension = dependency) => (
    <QueryClientProvider client={client}>
      <Capture extension={extension} />
    </QueryClientProvider>
  );
  const clickReload = async (duringReload?: () => Promise<void>) => {
    const settled = Promise.withResolvers<void>();
    const stop = client.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && ["success", "error"].includes(event.action.type)) settled.resolve();
    });
    try {
      await act(async () => {
        recovery.notice!.props.onReload();
        if (duringReload) await firstReloadStarted.promise;
        else await settled.promise;
      });
      if (duringReload) {
        await duringReload();
        await act(async () => {
          finishFirstReload.resolve();
          await settled.promise;
        });
      }
    } finally {
      stop();
    }
  };
  try {
    await i18n.changeLanguage("en");
    await getDashboardAccountStatusQuery(owner).read();
    await act(async () => {
      renderer = create(render());
    });
    await act(async () => {
      await execute.mutateAsync({ commandId: "kito.writers.command.runs", body: { params: {} } });
    });
    expect(recovery.notice?.props.title).toBe("Kito Dev needs to be reloaded");
    await act(async () => renderer!.update(render({ ...dependency, id: "replacement-instance" })));
    expect(recovery.notice?.props.onReload).toBeUndefined();
    await act(async () => renderer!.update(render()));
    await clickReload(async () => {
      await act(() => recovery.requireReload({ extensionId: "another.dependency", instanceId: "another-instance" }));
      expect(recovery.notice?.props.title).toBe("Kito Dev needs to be reloaded");
      expect(recovery.notice?.props.pending).toBe(true);
    });
    expect(recovery.notice?.props.title).toBe("Could not reload Kito Dev");
    expect(recovery.notice?.props.detail).toBe("The source could not be loaded.");
    await clickReload();
    expect(recovery.notice?.props.title).toBe("Kito Dev reloaded");
    expect(recovery.notice?.props.onReload).toBeUndefined();
    expect(calls).toEqual(Array(2).fill("/v1/projects/project/extensions/dependency-instance/reload"));
    await act(() => recovery.requireReload({ extensionId: "another.dependency", instanceId: "another-instance" }));
    expect(recovery.notice?.props.title).toBe("another.dependency needs to be reloaded");
    await act(() => recovery.dismiss());
    expect(recovery.notice).toBeUndefined();
  } finally {
    finishFirstReload.resolve();
    await act(async () => renderer?.unmount());
    await releaseRuntimeCollections(connection);
    await server.stop(true);
    if (previousLanguage) await i18n.changeLanguage(previousLanguage);
    environment.__PSTDIO_CONFIG__ = previousConfig;
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
