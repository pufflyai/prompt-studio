import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import { ProjectDefaultsCard } from "./project-defaults-card";

const codex = { id: "codex", name: "Codex", availability: { type: "INSTALLED" }, supportsModels: true };

for (const savedDefault of [null, "claude"]) {
  test(`with ${savedDefault ? "a disabled" : "no"} saved default, the default menu shows the harness sessions use and its model`, () => {
    const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    queries.setQueryData(["agents-info", "p"], [codex]);
    queries.setQueryData(["project-defaults", "p"], { default_agent_id: savedDefault, default_agent_model: null });
    queries.setQueryData(["agent-models", "codex", "p"], [{ id: "gpt-5", label: "GPT-5", isDefault: true }]);
    queries.setQueryData(["harness-param-defaults", "p", "codex", ""], { schema: {}, defaults: {} });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queries}>
        <WorkbenchThemeProvider>
          <ProjectDefaultsCard projectId="p" />
        </WorkbenchThemeProvider>
      </QueryClientProvider>,
    );
    expect(html).toContain(">GPT-5<");
  });
}
