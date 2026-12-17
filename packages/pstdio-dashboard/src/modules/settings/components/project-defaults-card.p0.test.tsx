import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import { ProjectDefaultsCard } from "./project-defaults-card";

const harness = (id: string, name: string) => ({
  id,
  name,
  availability: { type: "INSTALLED" },
  supportsModels: true,
});
const codex = harness("codex", "Codex");

const selectedModel = (agents: unknown[], savedDefault: string | null, savedModel: string | null = null) => {
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  queries.setQueryData(["agents-info", "p"], agents);
  queries.setQueryData(["project-defaults", "p"], { default_agent_id: savedDefault, default_agent_model: savedModel });
  queries.setQueryData(
    ["agent-models", "codex", "p"],
    [
      { id: "gpt-5", label: "GPT-5", isDefault: true },
      { id: "shared", label: "Shared" },
    ],
  );
  queries.setQueryData(["harness-param-defaults", "p", "codex", ""], { schema: {}, defaults: {} });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={queries}>
      <WorkbenchThemeProvider>
        <ProjectDefaultsCard projectId="p" />
      </WorkbenchThemeProvider>
    </QueryClientProvider>,
  );
  // The menu trigger's label names the selected model.
  return html.match(/aria-label="Select model"[^>]*>.*?<p[^>]*>([^<]*)<\/p>/s)?.[1];
};

test("a disabled harness's saved model does not carry over to the only enabled harness", () => {
  expect(selectedModel([codex], "claude", "shared")).toBe("GPT-5");
});

for (const savedDefault of [null, "claude"]) {
  test(`with ${savedDefault ? "a disabled" : "no"} saved default, the only enabled harness and its model are selected`, () => {
    expect(selectedModel([codex], savedDefault)).toBe("GPT-5");
  });
}

test("with several harnesses and no saved default, no harness is preselected", () => {
  expect(selectedModel([harness("claude", "Claude Code"), codex], null)).toBe("Select model");
});
