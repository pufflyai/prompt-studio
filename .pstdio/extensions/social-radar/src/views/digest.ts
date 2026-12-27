import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { buildDigestMarkdown } from "../digest-markdown";
import { filePresentation } from "../presentations";
import { radarItems, readRadar, threadSummaries } from "../radar-records";
import { readSettings } from "../settings";
import { radarChanged } from "../store";

export const digestView = defineComponentView({
  id: "digest",
  title: "Digest",
  icon: "file-text",
  presentation: filePresentation,
  source: {
    refreshEvents: [radarChanged],
    async load(ctx, { renderer }) {
      const id = renderer.resource?.id;
      const run = id ? await readRadar(ctx, "runs", id) : null;
      if (!run) return { emptyState: { title: "Run not found", description: "Pick a run under Runs." } };
      const threads = await threadSummaries(ctx);
      const ideas = await radarItems(ctx, "ideas", { "/value/runId": run.id });
      const { channels } = await readSettings(ctx.settings);
      return {
        fileName: "digest.md",
        mimeType: "text/markdown",
        content: buildDigestMarkdown(run, threads, ideas, channels),
        editable: false,
      };
    },
  },
});
