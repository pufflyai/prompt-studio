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

const render = (agents: unknown[], savedDefault: string | null) => {
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  queries.setQueryData(["agents-info", "p"], agents);
  queries.setQueryData(["project-defaults", "p"], { default_agent_id: savedDefault, default_agent_model: null });
  queries.setQueryData(["agent-models", "codex", "p"], [{ id: "gpt-5", label: "GPT-5", isDefault: true }]);
  queries.setQueryData(["harness-param-defaults", "p", "codex", ""], { schema: {}, defaults: {} });
  return renderToStaticMarkup(
    <QueryClientProvider client={queries}>
      <WorkbenchThemeProvider>
        <ProjectDefaultsCard projectId="p" />
      </WorkbenchThemeProvider>
    </QueryClientProvider>,
  );
};

for (const savedDefault of [null, "claude"]) {
  test(`with ${savedDefault ? "a disabled" : "no"} saved default, the only enabled harness and its model are selected`, () => {
    expect(render([codex], savedDefault)).toContain(">GPT-5<");
  });
}

test("with several harnesses and no saved default, no harness is preselected", () => {
  expect(render([harness("claude", "Claude Code"), codex], null)).not.toContain(">GPT-5<");
});
