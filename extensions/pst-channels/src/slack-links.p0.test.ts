import { expect, test } from "bun:test";
import { parseMarkdown } from "chat";
import { planReplySegments, resumeReplySegments } from "./reply-segments";
import { reconcileSlackStream } from "./reply-stream";
import { fencedBlocks, slackLinkSpans, slackLinks } from "./slack-links";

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
// and are posted as is; Slack reads each post on its own, so every post must close its code blocks.
const posted = (text: string, balanced = true) => {
  const messages = planReplySegments("thread", "request", text).map((part) => part.text);
  for (const message of messages) {
    expect(message.length).toBeLessThanOrEqual(3_000);
    if (!balanced) continue;
    for (const block of fencedBlocks(message)) expect(block.close).toBeLessThan(block.end);
    // Parsed on its own, a post has no stray fence marker in its text.
    expect(parsed(message).text).not.toMatch(/``|~~~/);
  }
  return messages;
};
type MarkdownNode = { type: string; value?: string; url?: string; children?: MarkdownNode[] };
// A post as Slack-flavored Markdown reads it: its code blocks, its other text and its link targets.
const parsed = (message: string) => {
  const found = { code: [] as string[], text: "", urls: [] as string[] };
  const walk = (node: MarkdownNode) => {
    if (node.type === "code") found.code.push(node.value ?? "");
    else if (node.type === "text") found.text += node.value ?? "";
    if (node.type === "link") found.urls.push(node.url ?? "");
    for (const child of node.children ?? []) walk(child);
  };
  walk(parseMarkdown(message) as MarkdownNode);
  return found;
};
// The code of all posts, which must be the reply's code: blocks are only cut between lines or within one.
const postedCode = (messages: string[]) =>
  messages
    .flatMap((message) => parsed(message).code)
    .join("")
    .replace(/\n/g, "");
// The text of posts without the fences added between them or whitespace, for comparing with the reply.
const content = (text: string) =>
  text
    .split("\n")
    .filter((line) => !/^ {0,3}(`{3,}|~{3,})\s*$/.test(line))
    .join("")
    .replace(/\s+/g, "");
// Links a post shows outside code, read from that post alone.
const shownLinks = (message: string) => slackLinkSpans(message).map(([from, to]) => message.slice(from, to));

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

test("code split across multipart messages stays code in each post, and the link after it opens the ticket", () => {
  const messages = posted(fenced);
  expect(messages.length).toBeGreaterThan(1);
  const expectedText = fenced.replace(`Filed [PS-7](${quoted})`, `Filed [PS-7](${opened})`);
  expect(content(messages.join("\n"))).toBe(content(expectedText));
  // Every quoted path stays in code; only the ticket link after the block is shown as a link.
  expect(messages.flatMap(shownLinks)).toEqual([`[PS-7](${opened})`]);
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
const delivered = (text: string, balanced = true) => {
  const messages = posted(text, balanced);
  expect(messages.length).toBeLessThanOrEqual(8);
  expect(content(messages.join("\n"))).toBe(content(slackLinks(text)));
  return messages;
};

test("splitting always advances, even when a fence's own lines are long", () => {
  for (const marker of ["`".repeat(1_500), "~".repeat(40), "```"]) {
    const text = `${marker}${"x".repeat(1_400)}\n${"code line\n".repeat(900)}${marker}\nDone.`;
    if (text.length > 23_200) continue;
    // Fence markers over 100 characters are not closed and reopened between posts.
    expect(delivered(text, marker.length <= 100).at(-1)).toEndWith("Done.");
  }
  delivered(`\`\`\`${"info".repeat(800)}\n${"y".repeat(9_000)}\n\`\`\``);
});

test("a reply at the length limit is delivered within eight messages", () => {
  // 92 code lines of 249 characters: under the 23,200-character limit.
  const block = `\`\`\`\n${Array.from({ length: 92 }, () => "z".repeat(249)).join("\n")}\n\`\`\``;
  expect(block.length).toBeLessThanOrEqual(23_200);
  delivered(block);
  delivered("a".repeat(23_200));
  delivered(`${"word ".repeat(3_000)}\n\n${"b".repeat(8_000)}`);
});

test("a ticket link after a code block cut at a post boundary is shown as a link in its post", () => {
  const after = `Filed [PS-1542](${page(opened)}).`;
  const link = `[PS-1542](${opened})`;
  // A closing fence at offset 3,000, across it, and later; backticks and tildes.
  for (const marker of ["```", "~~~"])
    for (const code of [2_995, 2_993, 3_100]) {
      const messages = delivered(`${marker}\n${"c".repeat(code)}\n${marker}\n${after}`);
      expect(messages.length).toBeGreaterThan(1);
      expect(shownLinks(messages.at(-1)!)).toEqual([link]);
    }
  // A dashboard path quoted in code stays code in its post.
  const messages = delivered(`~~~\n${"c".repeat(2_990)}\n${quoted}\n~~~\n${after}`);
  expect(messages.flatMap(shownLinks)).toEqual([link]);
  // An opening fence at the boundary.
  const opening = delivered(`${"a".repeat(2_997)}\n~~~text\n${quoted}\n~~~\nFiled [PS-7](${quoted}).`);
  expect(opening.flatMap(shownLinks)).toEqual([`[PS-7](${opened})`]);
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
  const shown = delivered(text).flatMap(shownLinks);
  expect(shown).toEqual(
    Array.from(
      { length: 8 },
      (_, index) => `[PS-${1000 + index}](${uri("&projectId=planner", `ticket/PS-${1000 + index}`)})`,
    ),
  );
});

test("a closing fence line longer than a post still advances and closes its block", () => {
  const after = `Filed [PS-1542](${page(opened)}).`;
  for (const marker of ["```", "~~~"]) {
    // The closing line starts a post and, with its trailing spaces, cannot fit in one.
    const text = `${marker}\n${"c".repeat(2_990)}\n${marker}${" ".repeat(3_100)}\n${after}`;
    const messages = delivered(text);
    for (const message of messages) expect(parsed(message).code).not.toContain("");
    expect(postedCode(messages)).toBe("c".repeat(2_990));
    expect(parsed(messages.at(-1)!).urls).toEqual([opened]);
  }
});

test("shrinking a post never splits an opening fence", () => {
  // The fence closed at the end of the first post would not fit after the opening line, so the post
  // ends before it, with the opening line whole in the next post.
  for (const marker of ["```", "~~~"]) {
    const code = Array.from({ length: 40 }, (_, line) => `line ${line}`).join("\n");
    const text = `${"a".repeat(2_994)}\n${marker}\n${code}\n${marker}\nFiled [PS-1542](${page(opened)}).`;
    const messages = delivered(text);
    expect(messages[1]).toStartWith(`${marker}\n`);
    expect(parsed(messages[0]!).code).toEqual([]);
    for (const message of messages) expect(parsed(message).code).not.toContain("");
    expect(postedCode(messages)).toBe(code.replace(/\n/g, ""));
    expect(parsed(messages.at(-1)!).urls).toEqual([opened]);
  }
});

test("inline code holding shorter backtick runs keeps its links as written", () => {
  const link = `[PS-7](${page(uri(""))})`;
  const broken = "[draft](/projects/planner/extensions/pstdio.planner/ticket)";
  for (const span of [`\`\` a \` ${link} \`\``, `\`\`\` \`\` ${broken} \`\`\``, `\`\` \` ${broken} \` \`\``]) {
    expect(slackLinks(span)).toBe(span);
    // A link after the span still opens the ticket.
    expect(slackLinks(`${span} then ${link}`)).toBe(`${span} then [PS-7](${opened})`);
  }
  // An unmatched backtick run is not code.
  expect(slackLinks(`\`\` ${link}`)).toBe(`\`\` [PS-7](${opened})`);
});

test("legacy links open through pst, with inline and fenced examples left alone", () => {
  const legacy = opened.replace("pst:", "pstdio:");
  const direct = `[PS-7](${legacy})`;
  const code = `\`${direct}\`\n\`\`\`\n${direct}\n\`\`\``;
  expect(slackLinks(`${direct} [PS-7](${page(legacy)})\n${code}`)).toBe(`[PS-7](${opened}) [PS-7](${opened})\n${code}`);
});

test("a multipart reply staged when legacy page links became labels keeps that split", async () => {
  const legacy = opened.replace("pst:", "pstdio:");
  const body = "a".repeat(3100);
  const old = planReplySegments("thread", "request", `PS-7 ${body}`);
  const first = old[0]!;
  const resumed = await resumeReplySegments("thread", "request", `[PS-7](${page(legacy)}) ${body}`, async (id) =>
    id === first.id ? Bun.CryptoHasher.hash("sha256", first.text, "hex") : undefined,
  );
  expect(resumed).toEqual({ parts: old, linksRewritten: true });
});
