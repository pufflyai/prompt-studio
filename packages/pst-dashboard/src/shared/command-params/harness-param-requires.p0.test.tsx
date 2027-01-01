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
  client.setQueryData(
    ["harness-presets", "text-generation"],
    [
      {
        id: "review",
        name: "Review",
        harnessId: "claude",
        model: "fast",
        params: { effort: "low" },
        effectiveParams: { effort: "low", verbose: true },
        supportsTextGeneration: true,
      },
      { id: "session", name: "Session", harnessId: "other", supportsTextGeneration: false },
    ],
  );
  let offered: string[] = [];
  let presets: string[] = [];
  let select: (id: string) => void = () => {};
  const changes: unknown[] = [];
  const Capture = ({ requires }: { requires?: "text-generation" }) => {
    const field = HarnessParamField({
      workbench,
      entry: { key: "harness", type: "harness", label: "Model" },
      value: JSON.stringify({ harnessId: "" }),
      disabled: false,
      harness: {
        presentation: "chat",
        preserveSettings: true,
        requires,
        settingsMode: "resolved",
        profileReferences: Boolean(requires),
      },
      onChange(value) {
        changes.push(JSON.parse(String(value)));
      },
    });
    offered = field.props.children[0].props.agentOptions.map((option: { value: string }) => option.value);
    select = field.props.children[0].props.onPresetChange;
    presets = field.props.children[0].props.presets.map((p: { id: string }) => p.id);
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
    expect(presets).toEqual(["review", "session"]);
    select("review");
    expect(changes).toEqual([{ harnessId: "claude", model: "fast", params: { effort: "low", verbose: true } }]);
    await act(async () => renderer?.update(show("text-generation")));
    expect(offered).toEqual(["claude"]);
    expect(presets).toEqual(["review"]);
    select("session");
    select("review");
    expect(changes.slice(1)).toEqual([{ profileId: "review" }]);
  } finally {
    await act(async () => renderer?.unmount());
    client.clear();
    await workbench.dispose();
    await releaseRuntimeCollections(connection);
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
