import { expect, test } from "bun:test";
import { planReplySegments } from "./reply-segments";
import { reconcileSlackStream } from "./reply-stream";
import { slackLinks } from "./slack-links";

const uri = (query: string, path = "ticket/PS-7") =>
  `pst://extension-resource/${path}?extensionId=pstdio.planner${query}`;
const page = (resource: string, project = "planner") =>
  `/projects/${project}/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(resource)}`;
const opened = uri("&projectId=planner");

test("Supervisor ticket links in Slack replies open the ticket in the desktop app", () => {
  expect(slackLinks(`Filed [PS-7](${page(opened)}) for you.`)).toBe(`Filed [PS-7](${opened}) for you.`);
  // A link without a project opens in the project its path names.
  expect(slackLinks(`[PS-7](${page(uri(""))})`)).toBe(`[PS-7](${opened})`);
  // Code in a label, a title and an angle-bracket destination are still links.
  expect(slackLinks(`[\`PS-7\`](${page(opened)})`)).toBe(`[\`PS-7\`](${opened})`);
  expect(slackLinks(`[PS-7](${page(opened)} "Open the ticket")`)).toBe(`[PS-7](${opened})`);
  expect(slackLinks(`[PS-7](<${page(opened)}>)`)).toBe(`[PS-7](${opened})`);
});

test("page links the desktop app cannot open keep only their text", () => {
  for (const path of [
    "/projects/planner/extensions/pstdio.planner/board",
    page(uri("&projectId=other")),
    page(uri("&projectId=")),
    page(`${opened}&projectId=other`),
    page(`${opened}&extensionId=other`),
    page(`${opened}&view=board`),
    page("pst://extension-resource/ticket/PS-7?projectId=planner"),
    page(uri("", "ticket")),
    page(uri("", "ticket/PS-7/extra")),
    page(uri("", "ticket/%0A")),
    page("https://example.com/ticket"),
    `${page(uri(""))}&resource=${encodeURIComponent(uri("&projectId=other"))}`,
  ])
    expect(slackLinks(`See [the board](${path}).`)).toBe("See the board.");
});

test("code keeps Prompt Studio links as written", () => {
  const link = `[PS-7](${page(uri(""))})`;
  const kept = [
    "[docs](https://example.com/projects/a)",
    `\`${link}\``,
    `\`\`${link}\`\``,
    `\`\`\`md\n${link}\n\`\`\``,
    `~~~\n${link}\n~~~`,
    "No links here.",
  ].join("\n");
  expect(slackLinks(kept)).toBe(kept);
  expect(slackLinks(`~~~\ncode\n~~~\n${link}`)).toBe(`~~~\ncode\n~~~\n[PS-7](${opened})`);
});

// A link that starts just before the 3,000-character boundary would otherwise be split.
const long = `${"a".repeat(2_980)} [PS-7](${page(opened)}) ${"b".repeat(200)}`;
const expected = `${"a".repeat(2_980)} [PS-7](${opened}) ${"b".repeat(200)}`;

test("a link at the segment boundary is rewritten whole in multipart replies", () => {
  const parts = planReplySegments("thread", "request", long);
  expect(parts.map(({ text }) => text).join("")).toBe(expected);
  expect(parts.some(({ text }) => text.includes("/projects/"))).toBe(false);
});

test("a link at the segment boundary is rewritten whole in streamed replies", async () => {
  const sent: string[] = [];
  const status = await reconcileSlackStream({
    conversationId: "thread",
    requestId: "request",
    recipientId: "U1",
    text: long,
    dispatch: async ({ action }) => {
      if ("text" in action) sent.push(action.text);
      return { status: "delivered", receipt: "1710000000.000001", retryAt: null };
    },
  });
  expect(status).toBe("delivered");
  expect(sent.join("")).toBe(expected);
});
