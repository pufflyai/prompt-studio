import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { apiClientOptions } from "@/lib/api";
import { releaseRuntimeCollections, retainRuntimeCollections } from "@/lib/sync/collections";
import { getProjectExtensionQueries } from "./project-extension-queries";
import { useProjectExtensions } from "./use-project-extensions";

test.each(["marketplace", "webview"] as const)("%s refreshes controls after obtaining team policy", async (purpose) => {
  const projectId = "team-project";
  const restriction = purpose === "webview" ? "sourceRestriction" : "choiceRestriction";
  const policy = Promise.withResolvers<void>();
  const extension = {
    id: "fixture",
    installedExtensionId: "fixture-source",
    installName: "fixture",
    extensionId: "test.fixture",
    version: "1.0.0",
    sourcePath: "/fixture",
  };
  let policyCached = false;
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname !== `/v1/projects/${projectId}/extensions`)
        return Response.json({ login: null, features: null, cloudProjects: [], cloudProjectsLoaded: true });
      if (!url.searchParams.has("installedOnly")) {
        await policy.promise;
        policyCached = true;
      }
      const restrictions = policyCached ? {} : { [restriction]: "policy-unavailable" };
      return Response.json({ extensions: [{ ...extension, ...restrictions }], marketplace: [] });
    },
  });
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __PSTDIO_CONFIG__?: { apiBaseUrl: string };
  };
  const previousAct = globals.IS_REACT_ACT_ENVIRONMENT;
  const previousConfig = globals.__PSTDIO_CONFIG__;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const connection = apiClientOptions();
  const owner = retainRuntimeCollections(connection);
  const queries = getProjectExtensionQueries(projectId, { owner });
  let view: ReactTestRenderer | undefined;
  const Controls = () => {
    const inventory = useProjectExtensions(projectId, purpose);
    const current = inventory.data?.extensions[0];
    return <button disabled={!current || Boolean(current[restriction])}>Enable</button>;
  };
  try {
    await act(async () => {
      view = create(<Controls />);
      await queries.installed.read();
    });
    expect(view!.root.findByType("button").props.disabled).toBe(true);
    expect(queries.extensions.getSnapshot().fetching).toBe(true);

    await act(async () => {
      policy.resolve();
      await queries.extensions.read();
    });
    await act(async () => {
      // Join any re-read started by the displayed inventory.
      await queries.installed.read();
    });
    expect(view!.root.findByType("button").props.disabled).toBe(false);
  } finally {
    policy.resolve();
    await act(async () => view?.unmount());
    await releaseRuntimeCollections(connection);
    await server.stop(true);
    globals.__PSTDIO_CONFIG__ = previousConfig;
    globals.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
