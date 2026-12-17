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
    // URL parsing resolves dot segments, so these would name another resource.
    page(uri("", "ticket/..")),
    page(uri("", "ticket/.")),
    page(uri("", "ticket/%2E%2E")),
    page(uri("", "%2e/PS-7")),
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
  // Indented opening and closing fences up to three spaces still close the block.
  expect(slackLinks(`  ~~~\ncode\n  ~~~\n${link}`)).toBe(`  ~~~\ncode\n  ~~~\n[PS-7](${opened})`);
  expect(slackLinks(`   \`\`\`\n${link}\n   \`\`\`\n${link}`)).toBe(`   \`\`\`\n${link}\n   \`\`\`\n[PS-7](${opened})`);
});

// A link that starts just before the 3,000-character boundary would otherwise be split.
const long = `${"a".repeat(2_980)} [PS-7](${page(opened)}) ${"b".repeat(200)}`;
const expected = `${"a".repeat(2_980)} [PS-7](${opened}) ${"b".repeat(200)}`;
// What Slack receives for each multipart message: the transport rewrites each posted message once.
const posted = (text: string) => planReplySegments("thread", "request", text).map((part) => slackLinks(part.text));

test("each multipart Slack message holds a whole ticket link", () => {
  const messages = posted(long);
  expect(messages).toHaveLength(2);
  expect(messages[1]).toContain(`[PS-7](${opened})`);
  expect(messages.join("")).toBe(expected);
  for (const message of messages) {
    expect(message.length).toBeLessThanOrEqual(3_000);
    expect(message).not.toContain("/projects/");
  }
});

test("a streamed reply is rewritten once, before splitting", async () => {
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

// A code block longer than one Slack message, quoting a dashboard path, then a ticket link.
const quoted = page(opened);
const block = Array.from({ length: 80 }, (_, line) => `${line} ${quoted}`).join("\n");
const fenced = `Steps:\n\n\`\`\`text\n${block}\n\`\`\`\n\nFiled [PS-7](${quoted}).`;

test("code split across multipart messages stays code in each message", () => {
  const messages = posted(fenced);
  expect(messages.length).toBeGreaterThan(1);
  for (const [index, message] of messages.entries()) {
    expect(message.length).toBeLessThanOrEqual(3_000);
    // Each message opens and closes its own part of the block, and its code keeps the literal path.
    expect(message.match(/^```/gm)).toHaveLength(2);
    if (index) expect(message).toStartWith("```text\n");
    if (index < messages.length - 1) expect(message).toEndWith("\n```");
  }
  const unwrapped = messages.map((message, index) => {
    const body = index ? message.slice("```text\n".length) : message;
    // The closing fence follows the line break that ends the last code line.
    return index < messages.length - 1 ? body.slice(0, -"```".length) : body;
  });
  expect(unwrapped.join("")).toBe(fenced.replace(`Filed [PS-7](${quoted})`, `Filed [PS-7](${opened})`));
  expect(messages.at(-1)).toEndWith(`Filed [PS-7](${opened}).`);
});

test("code split across stream segments stays code in the one Slack message", async () => {
  const sent: string[] = [];
  await reconcileSlackStream({
    conversationId: "thread",
    requestId: "request",
    recipientId: "U1",
    text: fenced,
    dispatch: async ({ action }) => {
      if ("text" in action) sent.push(action.text);
      return { status: "delivered", receipt: "1710000000.000001", retryAt: null };
    },
  });
  expect(sent.length).toBeGreaterThan(1);
  expect(sent.join("")).toBe(fenced.replace(`Filed [PS-7](${quoted})`, `Filed [PS-7](${opened})`));
});
