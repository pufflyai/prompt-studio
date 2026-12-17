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
// What Slack receives for each multipart message. Segments are rewritten as one reply before splitting
// and are posted as is.
const posted = (text: string) => planReplySegments("thread", "request", text).map((part) => part.text);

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

test("code split across multipart messages keeps its literal paths, and the link after it opens the ticket", () => {
  const messages = posted(fenced);
  expect(messages.length).toBeGreaterThan(1);
  for (const message of messages) expect(message.length).toBeLessThanOrEqual(3_000);
  expect(messages.join("")).toBe(fenced.replace(`Filed [PS-7](${quoted})`, `Filed [PS-7](${opened})`));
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

// Each delivered message must fit Slack, and splitting must end.
const delivered = (text: string) => {
  const messages = posted(text);
  expect(messages.length).toBeLessThanOrEqual(8);
  for (const message of messages) expect(message.length).toBeLessThanOrEqual(3_000);
  return messages;
};

test("splitting always advances, even when a fence's own lines are long", () => {
  for (const marker of ["`".repeat(1_500), "~".repeat(40), "```"]) {
    const text = `${marker}${"x".repeat(1_400)}\n${"code line\n".repeat(900)}${marker}\nDone.`;
    if (text.length > 23_200) continue;
    expect(delivered(text).at(-1)).toEndWith("Done.");
  }
  const opening = `\`\`\`${"info".repeat(800)}\n${"y".repeat(9_000)}\n\`\`\``;
  expect(delivered(opening).join("")).toBe(opening);
});

test("a reply at the length limit is delivered within eight messages", () => {
  // 92 code lines of 249 characters: under the 23,200-character limit.
  const block = `\`\`\`\n${Array.from({ length: 92 }, () => "z".repeat(249)).join("\n")}\n\`\`\``;
  expect(block.length).toBeLessThanOrEqual(23_200);
  expect(delivered(block).join("")).toBe(block);
  delivered("a".repeat(23_200));
  delivered(`${"word ".repeat(3_000)}\n\n${"b".repeat(8_000)}`);
});

test("a ticket link after a code block cut at a message boundary still opens the ticket", () => {
  const after = `Filed [PS-1542](${page(opened)}).`;
  // An opening line, code and a newline put the closing fence at offset 3,000, then across it.
  for (const code of [2_995, 2_993]) {
    const text = `~~~\n${"c".repeat(code)}\n~~~\n${after}`;
    expect(text.indexOf("\n~~~\n") + 1).toBe(code + 5);
    const messages = delivered(text);
    expect(messages.length).toBeGreaterThan(1);
    expect(messages.at(-1)).toEndWith(`Filed [PS-1542](${opened}).`);
  }
  // A dashboard path quoted in code keeps its text.
  const quotedCode = `~~~\n${"c".repeat(2_990)}\n${quoted}\n~~~\n${after}`;
  expect(delivered(quotedCode).join("")).toBe(quotedCode.replace(after, `Filed [PS-1542](${opened}).`));
  // An opening fence at the boundary.
  const opening = `${"a".repeat(2_997)}\n~~~text\n${quoted}\n~~~\nFiled [PS-7](${quoted}).`;
  const messages = delivered(opening);
  expect(messages.join("")).toBe(opening.replace(`Filed [PS-7](${quoted})`, `Filed [PS-7](${opened})`));
});

test("ticket links are kept whole by budgeting with their rewritten length", () => {
  // Eight Planner links of 260 characters at offsets 2,850, 5,700, … 22,800: they only fit eight
  // messages whole once rewritten.
  const link = (index: number) => {
    const ticket = `[PS-${1000 + index}](${page(uri("&projectId=planner", `ticket/PS-${1000 + index}`))})`;
    return `${ticket}${"_".repeat(260 - ticket.length)}`;
  };
  let text = "";
  for (let index = 0; index < 8; index++) text += `${"t".repeat(2_850 * (index + 1) - text.length)}${link(index)}`;
  expect(text.length).toBe(23_060);
  const messages = delivered(text);
  for (let index = 0; index < 8; index++) {
    const ticket = `[PS-${1000 + index}](${uri("&projectId=planner", `ticket/PS-${1000 + index}`)})`;
    expect(messages.filter((message) => message.includes(ticket))).toHaveLength(1);
  }
  for (const message of messages) expect(message).not.toContain("/projects/");
});
