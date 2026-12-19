export const terms = [
  [
    "Canvas",
    "Prompt Studio’s interactive design preview. Open a Canvas to try a proposed interaction before accepting it.",
  ],
  [
    "Decision Book",
    "The project view where you review ideas, revisit accepted decisions and request changes to versioned rules.",
  ],
  [
    "Planner",
    "The Prompt Studio extension that tracks tickets, their activity and the workspaces used to implement them.",
  ],
  ["pst", "The Prompt Studio command-line tool. Run pst pstdio.decision-book read to inspect this workspace’s book."],
  [
    "RB",
    "A core rule in the project book. In RB 4.A.5, 4 identifies the chapter and A.5 identifies the rule within it.",
  ],
  ["RBE", "A rule for a Prompt Studio extension. RBE 23 covers Decision Book."],
  ["UI Canvas", "The extension that builds Canvas previews from the project’s .canvas.tsx files."],
  [
    "Workbench",
    "Prompt Studio’s layout for pages and panels. A book entry opens in Side while the list stays in Main.",
  ],
  [
    "Workspace",
    "A Prompt Studio working copy. Decision Book keeps local ideas and pending rule changes separate for each workspace.",
  ],
] as const;
const plurals = new Map([
  ["Canvas", "(?:es)?"],
  ["Workspace", "s?"],
]);
export const termsFor = (text: string) =>
  terms.filter(([name]) => new RegExp(`\\b${name}${plurals.get(name) ?? ""}\\b`, "i").test(text)).map(([name]) => name);
