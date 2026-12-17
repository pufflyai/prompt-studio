import { expect, test } from "bun:test";
import { slackLinks } from "./slack-links";

const uri = (query: string) => `pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner${query}`;
const page = (resource: string, project = "planner") =>
  `/projects/${project}/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(resource)}`;

test("Supervisor ticket links in Slack replies open the ticket in the desktop app", () => {
  expect(slackLinks(`Filed [PS-7](${page(uri("&projectId=planner"))}) for you.`)).toBe(
    `Filed [PS-7](${uri("&projectId=planner")}) for you.`,
  );
  // A link without a project opens in the project its path names.
  expect(slackLinks(`[PS-7](${page(uri(""))})`)).toBe(`[PS-7](${uri("&projectId=planner")})`);
});

test("page links Slack cannot open keep their text, and other text is unchanged", () => {
  for (const path of [
    "/projects/planner/extensions/pstdio.planner/board",
    page(uri("&projectId=other")),
    page(`${uri("&projectId=planner")}&projectId=other`),
    page("https://example.com/ticket"),
    `${page(uri(""))}&resource=${encodeURIComponent(uri("&projectId=other"))}`,
  ])
    expect(slackLinks(`See [the board](${path}).`)).toBe("See the board.");
  const kept = [
    "[docs](https://example.com/projects/a)",
    `\`[PS-7](${page(uri(""))})\``,
    `\`\`\`\n[PS-7](${page(uri(""))})\n\`\`\``,
    "No links here.",
  ].join("\n");
  expect(slackLinks(kept)).toBe(kept);
});
