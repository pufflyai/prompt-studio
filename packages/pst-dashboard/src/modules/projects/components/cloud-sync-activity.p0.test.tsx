import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import type { ProjectSyncSource } from "pstdio-api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { CloudSyncActivity } from "./cloud-sync-activity";

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { projects: {} } } });
const activity = (source: Partial<ProjectSyncSource>) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ChakraProvider value={psTheme}>
        <QueryClientProvider client={new QueryClient()}>
          <CloudSyncActivity
            projectId="p"
            sources={[
              {
                id: "records",
                name: "Team notes",
                phase: "synchronizing-records",
                files: [],
                downloaded: false,
                busy: false,
                connected: true,
                canRetry: true,
                ...source,
              },
            ]}
          />
        </QueryClientProvider>
      </ChakraProvider>
    </I18nextProvider>,
  );

test("only a connected Records source with a current decision offers to start from this copy", () => {
  const continuationId = crypto.randomUUID();
  for (const id of ["records", "private"]) {
    const waiting = activity({ id, continuationId });
    expect(waiting).toContain("Continue from this device");
    expect(waiting).toContain("Waiting for a device");
    expect(waiting).toContain("this copy of Team notes");
    expect(waiting).not.toContain('aria-label="Retry Team notes"');
    expect(waiting).not.toContain(continuationId);
  }
  for (const source of [{}, { id: "extension", continuationId }, { connected: false, continuationId }]) {
    const offline = activity(source);
    expect(offline).not.toContain("Continue from this device");
    expect(offline).toContain('aria-label="Retry Team notes"');
  }
});
