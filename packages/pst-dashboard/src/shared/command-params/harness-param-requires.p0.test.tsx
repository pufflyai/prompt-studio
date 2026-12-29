import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { apiClientOptions } from "@/lib/api";
import { releaseRuntimeCollections, retainRuntimeCollections } from "@/lib/sync/collections";
import { createWorkbench } from "@/workbench/public/index";
import { HarnessParamField } from "./harness-param-field";

test("a text generation picker offers only harnesses that can answer outside a session", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const connection = apiClientOptions();
  const owner = retainRuntimeCollections(connection);
  owner.getWriter("projects")!.upsert({ id: "text-generation", name: "Text generation" });
  const workbench = createWorkbench();
  workbench.context.set("dashboard.project.id", "text-generation");
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const agent = { supportsModels: true, availability: { type: "INSTALLED" } };
  client.setQueryData(
    ["agents-info", "text-generation"],
    [
      { ...agent, id: "claude", name: "Claude", supportsTextGeneration: true },
      { ...agent, id: "other", name: "Other" },
    ],
  );
  let offered: string[] = [];
  const Capture = ({ requires }: { requires?: "text-generation" }) => {
    const field = HarnessParamField({
      workbench,
      entry: { key: "harness", type: "harness", label: "Model" },
      value: JSON.stringify({ harnessId: "" }),
      disabled: false,
      harness: { presentation: "chat", preserveSettings: true, requires },
      onChange() {},
    });
    offered = field.props.children[0].props.agentOptions.map((option: { value: string }) => option.value);
    return null;
  };
  const show = (requires?: "text-generation") => (
    <QueryClientProvider client={client}>
      <Capture requires={requires} />
    </QueryClientProvider>
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(show());
    });
    expect(offered).toEqual(["claude", "other"]);
    await act(async () => renderer?.update(show("text-generation")));
    expect(offered).toEqual(["claude"]);
  } finally {
    await act(async () => renderer?.unmount());
    client.clear();
    await workbench.dispose();
    await releaseRuntimeCollections(connection);
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
