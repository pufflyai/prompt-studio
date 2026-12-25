import { defineCommand, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { buildAnalysis } from "../analysis";
import { radarItems } from "../radar-records";
import { siteSchema } from "../schemas";
import { readSettings } from "../settings";
import { channelNames } from "../sites";
import { newest } from "../store";

export const listAnalysis = defineCommand({
  id: "list-analysis",
  title: "Read the radar analysis",
  cli: true,
  params: {
    site: params.text({ description: "Count one site only." }),
    days: params.number({ description: "Days to count, 14 by default." }),
  },
  async run(ctx, { site, days }) {
    const finished = newest(
      (await radarItems(ctx, "runs")).filter((run) => run.status === "done"),
      (run) => run.finishedAt ?? "",
    );
    const analysis = buildAnalysis({
      threads: await radarItems(ctx, "threads"),
      days: z
        .number()
        .int()
        .min(1)
        .max(90)
        .parse(days ?? 14),
      site: site ? siteSchema.parse(site) : undefined,
    });
    const { channels } = await readSettings(ctx.settings);
    // The site filter lists configured channels; names also cover threads from removed channels.
    return {
      ...analysis,
      channels: channels.map(({ id, name }) => ({ id, name })),
      channelNames: channelNames(channels),
      updatedAt: finished[0]?.finishedAt ?? null,
    };
  },
});
