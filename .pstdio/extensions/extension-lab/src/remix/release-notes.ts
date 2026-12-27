import { milestones, type ZiplineIssue } from "../apps/zipline-data";

/** Links in the notes name an issue. The view opens it. */
export const issueLink = "#issue/";

/** What a finished issue means for the people who use Zipline. The brackets become the link. */
const themes: readonly { title: string; notes: Record<string, string> }[] = [
  {
    title: "Faster",
    notes: {
      "ZIP-118":
        "The [first download is a third of its old size](), because charts and settings load when you open them.",
      "ZIP-130": "Your [last board appears at once](), marked as stale until the network answers.",
      "ZIP-131": "Zipline [starts in half the time]() on a slow laptop.",
    },
  },
  {
    title: "Quieter",
    notes: {
      "ZIP-122": "Changes to the same issue now [arrive as one message]() instead of nine.",
      "ZIP-123": "[Quiet hours]() hold everything back until you start work.",
      "ZIP-126": "A new guide explains [which changes notify you]().",
    },
  },
  {
    title: "Easier to use",
    notes: {
      "ZIP-129": "Press `?` anywhere to [see the shortcuts]() for the page.",
      "ZIP-121": "Close an issue and the [keyboard returns]() to where you were.",
      "ZIP-124": "The [priority icons]() differ in shape now, not only in color.",
      "ZIP-128": "Your [filters stay]() when you switch between the board and the list.",
      "ZIP-134": "[Screen readers announce]() a card that moved, with its new column.",
      "ZIP-135": "[Saved filters]() follow you to a new laptop.",
    },
  },
];

const linkTo = ({ id, title }: ZiplineIssue) => `[${title}](${issueLink}${id})`;

/** Writes the release notes from the issues, so they are never out of date. */
export const releaseNotes = (issues: readonly ZiplineIssue[]) => {
  const shipped = issues.filter(({ status }) => status === "Done");
  const told = themes.map(({ title, notes }) => {
    const done = shipped.filter(({ id }) => notes[id]);
    const text = done.map(({ id }) => notes[id]!.replace("]()", `](${issueLink}${id})`)).join(" ");
    return { done, text: text && `### ${title}\n\n${text}` };
  });
  const written = new Set(told.flatMap(({ done }) => done));
  const rest = shipped.filter((issue) => !written.has(issue));
  const waiting = milestones.flatMap(({ id, label }) => {
    const [first, ...others] = issues.filter((issue) => issue.milestone === id && issue.status !== "Done");
    if (!first) return [];
    return [`- **${label}:** ${linkTo(first)}${others.length ? ` and ${others.length} more` : ""}`];
  });
  return [
    ...told.map(({ text }) => text),
    rest.length ? `### Also done\n\n${rest.map(linkTo).join(", ")}.` : "",
    waiting.length ? `### Still to come\n\n${waiting.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
};
