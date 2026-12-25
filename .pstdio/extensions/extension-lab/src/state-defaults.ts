import { boomboxTracks } from "./apps/boombox-data";
import { type KilnObject, kilnObjects } from "./apps/kiln-data";
import { pigeonThreads } from "./apps/pigeon-data";
import { scribbleDocuments } from "./apps/scribble-data";
import { type IssueStatus, type ZiplineIssue, ziplineIssues } from "./apps/zipline-data";
import { defaultPlans, skyTargets } from "./observatory/data";

export const documentMarkdown = (document: (typeof scribbleDocuments)[number]) =>
  [
    document.intro,
    "",
    ...document.sections.flatMap((section) => [`## ${section.title}`, "", section.body, ""]),
    "## Next steps",
    "",
    ...document.tasks.map((task) => `- ${task}`),
    ...(document.id === "north-star"
      ? ["", "See [Field notes](#note/field-notes) for the research behind this plan."]
      : []),
  ].join("\n");

export const exampleDefaults = {
  scribble: {
    favoriteIds: ["north-star"],
    documents: scribbleDocuments,
    contentById: Object.fromEntries(scribbleDocuments.map((document) => [document.id, documentMarkdown(document)])),
  },
  boombox: {
    playing: false,
    playbackStartedAt: 0,
    likedIds: ["paper-moon"],
    queueIds: [] as string[],
    filter: "Playlist",
    query: "",
  },
  zipline: {
    issues: {} as Record<string, ZiplineIssue>,
    statuses: Object.fromEntries(ziplineIssues.map((issue) => [issue.id, issue.status])) as Record<string, IssueStatus>,
    comments: {} as Record<string, string[]>,
  },
  pigeon: {
    query: "",
    archivedIds: [] as string[],
    starredIds: pigeonThreads.filter((thread) => thread.starred).map((thread) => thread.id),
    readIds: [pigeonThreads[0].id],
    folder: "Inbox",
    notice: "",
    composing: false,
    sent: [] as { id: string; to: string; subject: string; body: string }[],
    draft: { to: "", subject: "", body: "" },
  },
  observatory: { plans: defaultPlans },
  kiln: {
    frame: 1,
    playing: false,
    playbackStartedAt: 0,
    // Saved before the still-life scene, `objectStates` held a different set of objects; this key starts fresh.
    objects: Object.fromEntries(
      kilnObjects.map(({ id, color, position, positionKeys }) => [id, { color, position, positionKeys }]),
    ) as Record<string, Pick<KilnObject, "color" | "position" | "positionKeys">>,
  },
};

export type ExampleName = keyof typeof exampleDefaults;
export const exampleNames = Object.keys(exampleDefaults) as ExampleName[];
export const exampleResources = {
  marmalade: [{ type: "marmalade.document", id: "great-wave", label: "Great Wave" }],
  scribble: scribbleDocuments.map((doc) => ({ type: "scribble.document", id: doc.id, label: doc.title })),
  boombox: boomboxTracks.map((track) => ({ type: "boombox.track", id: track.id, label: track.title })),
  zipline: ziplineIssues.map((issue) => ({ type: "zipline.issue", id: issue.id, label: issue.title })),
  pigeon: pigeonThreads.map((thread) => ({ type: "pigeon.thread", id: thread.id, label: thread.subject })),
  observatory: skyTargets.map((target) => ({ type: "observatory.target", id: target.id, label: target.name })),
  kiln: kilnObjects.map((object) => ({ type: "kiln.object", id: object.id, label: object.name })),
};
