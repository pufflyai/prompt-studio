import type { CommandContext } from "@pstdio/sdk/extensions";
import { readExampleState, writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { issueRef } from "./refs";

type Sample = { issue: string; author: string; hoursAgo: number } & (
  | { comment: string }
  | { field: string; to: string }
);

const samples: Sample[] = [
  {
    issue: "ZIP-131",
    author: "Iris Bell",
    hoursAgo: 2,
    comment: "Down to **1.8 s** on the slow laptop. Fonts are the last 300 ms.",
  },
  { issue: "ZIP-135", author: "Noah Kim", hoursAgo: 3, field: "status", to: "In review" },
  {
    issue: "ZIP-134",
    author: "Maya Chen",
    hoursAgo: 5,
    comment: "Works in VoiceOver. NVDA reads the column twice, so I left one note in the review.",
  },
  { issue: "ZIP-138", author: "Noah Kim", hoursAgo: 22, field: "status", to: "In progress" },
  { issue: "ZIP-130", author: "Iris Bell", hoursAgo: 26, field: "status", to: "Done" },
  {
    issue: "ZIP-132",
    author: "Alex Stone",
    hoursAgo: 28,
    comment: "Plain text version is in. Can someone read it on a phone?",
  },
  {
    issue: "ZIP-132",
    author: "Ari Park",
    hoursAgo: 27,
    comment: "Read it on the train. The first line does all the work, nice.",
  },
  { issue: "ZIP-131", author: "Iris Bell", hoursAgo: 30, field: "estimate", to: "8" },
  { issue: "ZIP-140", author: "Maya Chen", hoursAgo: 47, field: "priority", to: "High" },
  { issue: "ZIP-129", author: "Maya Chen", hoursAgo: 74, field: "status", to: "Done" },
  {
    issue: "ZIP-137",
    author: "Alex Stone",
    hoursAgo: 76,
    comment: "Eight of ten teams read updates on Monday morning. Let's send at 07:00 local time.",
  },
  { issue: "ZIP-142", author: "Maya Chen", hoursAgo: 78, field: "priority", to: "High" },
];

const entryOf = (sample: Sample) =>
  "comment" in sample
    ? { kind: "comment" as const, body: sample.comment }
    : {
        kind: "change" as const,
        body: `Changed ${sample.field}`,
        changes: [{ field: sample.field, before: null, after: sample.to }],
      };

/**
 * Gives the sample issues a past, once per project. After this the platform owns the Activity:
 * new comments and changes join these entries on the issue and in the Overview feed.
 */
export const importSampleActivity = async (
  ctx: Pick<CommandContext, "storage" | "events" | "activity" | "extensionId" | "projectId">,
) => {
  if ((await readExampleState(ctx.storage, "remix")).sampledAt) return;
  // Whole hours: two views that open together import the same entries, and the platform keeps one of each.
  const now = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  await writeExampleState(ctx.storage, "remix", [{ path: ["sampledAt"], value: new Date(now).toISOString() }]);
  for (const sample of samples) {
    const resource = issueRef(sample.issue, ctx);
    await ctx.activity.importEntry(resource, {
      entry: { key: `sample:${sample.hoursAgo}`, ...entryOf(sample) },
      author: { type: "user", id: `sample:${sample.author}`, name: sample.author },
      createdAt: new Date(now - sample.hoursAgo * 3_600_000).toISOString(),
      source: resource,
    });
  }
  await ctx.events.emit(examplesChanged, { name: "zipline" });
};
