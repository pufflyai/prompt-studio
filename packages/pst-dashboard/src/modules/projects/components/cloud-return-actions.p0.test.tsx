import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { CloudReturnActions } from "./cloud-return-actions";

test("replaced changes identify affected records without offering to upload or discard them", () => {
  const record = {
    extensionId: "planner",
    recordId: "ticket",
    label: "PS-42",
    fields: ["/title"],
    deleted: false,
    whole: false,
    replacedAt: 123,
  };
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <QueryClientProvider client={new QueryClient()}>
        <CloudReturnActions projectId="project" changes={{ total: 1, records: [record] }} />
      </QueryClientProvider>
    </ChakraProvider>,
  );
  expect(html).toContain("PS-42");
  expect(html).toContain("Dismiss");
  expect(html).not.toContain("Sync offline changes");
  expect(html).not.toContain("Keep Cloud version");
});
