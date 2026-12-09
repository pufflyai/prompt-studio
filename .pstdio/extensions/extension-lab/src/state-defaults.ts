import { boomboxTracks } from "./apps/boombox-data";
import { type KilnVector, kilnObjects } from "./apps/kiln-data";
import { pigeonThreads } from "./apps/pigeon-data";
import { scribbleDocuments } from "./apps/scribble-data";
import { type IssueStatus, type ZiplineIssue, ziplineIssues } from "./apps/zipline-data";

export const documentMarkdown = (document: (typeof scribbleDocuments)[number]) =>
  [
    document.intro,
    "",
    ...document.sections.flatMap((section) => [`## ${section.title}`, "", section.body, ""]),
    "## Next steps",
    "",
    ...(document.id === "north-star"
      ? ["See [Field notes](#note/field-notes) for the research behind this plan.", ""]
      : []),
    ...document.tasks.map((task, index) => `- [${document.id === "north-star" && index === 0 ? "x" : " "}] ${task}`),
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
    queueIds: ["afterimage", "still-life"],
    filter: "Your library",
    query: "",
  },
  zipline: {
    issues: {} as Record<string, ZiplineIssue>,
    statuses: Object.fromEntries(ziplineIssues.map((issue) => [issue.id, issue.status])) as Record<string, IssueStatus>,
  },
  pigeon: {
    query: "",
    archivedIds: [] as string[],
    starredIds: pigeonThreads.filter((thread) => thread.starred).map((thread) => thread.id),
    readIds: [] as string[],
    folder: "Inbox",
    composing: false,
    sent: [] as { id: string; to: string; subject: string; body: string }[],
    draft: { to: "", subject: "", body: "" },
  },
  kiln: {
    frame: 42,
    playing: false,
    playbackStartedAt: 0,
    objectStates: Object.fromEntries(
      kilnObjects.map((object) => [
        object.id,
        {
          position: object.position,
          rotation: object.rotation,
          scale: object.scale,
          visible: true,
          positionKeys: [] as { frame: number; position: KilnVector }[],
          color: (
            { blue: "#94acbd", orange: "#e5bc9b", purple: "#d58157", yellow: "#e7cf91" } as Record<string, string>
          )[object.tint],
        },
      ]),
    ),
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
  kiln: kilnObjects.map((object) => ({ type: "kiln.object", id: object.id, label: object.name })),
};
