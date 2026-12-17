import { expect, test } from "bun:test";
import { defaultPageResourceCodec, type ResourceRef } from "@pstdio/sdk/extensions";
import { editableReferenceText, linkReferences, prepareReferences } from "./message-references";

const ticket = { id: "first", projectId: "project", extensionId: "planner", type: "ticket", shorthand: "PS-123" };
const source = { id: "session", projectId: "project", extensionId: "pstdio", type: "session" };
const search = async () => [{ resource: ticket }];

test("references preserve punctuation and ignore code, fragments and fuzzy results", async () => {
  const uri = defaultPageResourceCodec.toUri(ticket);
  const result = await prepareReferences("See #PS-123, (#ps-123). `#PS-123` /url#PS-123 #PS-12", search);
  expect(result.text).toBe(`See [#PS-123](${uri}), ([#ps-123](${uri})). \`#PS-123\` /url#PS-123 #PS-12`);
  expect(result.targets).toEqual([ticket]);
});
test("an ambiguous or unavailable shorthand stays literal", async () => {
  const text = "#PS-123";
  expect(
    await prepareReferences(text, async () => [{ resource: ticket }, { resource: { ...ticket, id: "second" } }]),
  ).toEqual({ text, targets: [] });
  expect(await prepareReferences(text, async () => [])).toEqual({ text, targets: [] });
});
test("existing roles survive repeated references across pages", async () => {
  const added: ResourceRef[] = [];
  const report = { ...ticket, type: "report", id: "next" };
  await linkReferences(
    {
      list: async ({ cursor }) =>
        cursor ? { items: [{ source, target: { ...ticket, role: "primary" } }] } : { items: [], nextCursor: "next" },
      add: async (_, targets) => {
        added.push(...targets);
      },
    },
    source,
    [ticket, report, source],
  );
  expect(added).toEqual([report]);
});

test("code spans close only on matching backtick runs and cannot link a session", async () => {
  const sample = "Use ``some ` #PS-123 command`` or ``another\n#PS-123 sample``";
  expect(await prepareReferences(sample, search)).toEqual({ text: sample, targets: [] });
  const result = await prepareReferences(`${sample} then #PS-123`, search);
  expect(result.text).toBe(`${sample} then [#PS-123](${defaultPageResourceCodec.toUri(ticket)})`);
  expect(result.targets).toEqual([ticket]);
});

test("indented Markdown samples keep their literal references", async () => {
  const sample = "Example:\n\n    echo #PS-123\n\techo #PS-123";
  expect(await prepareReferences(sample, search)).toEqual({ text: sample, targets: [] });
  const result = await prepareReferences(`${sample}\n\nSee #PS-123`, search);
  expect(result.text).toBe(`${sample}\n\nSee [#PS-123](${defaultPageResourceCodec.toUri(ticket)})`);
});

test("indentation inside paragraphs and lists keeps mentions, link labels stay literal", async () => {
  for (const body of ["See\n    #PS-123", "- Main tasks\n    - #PS-123"]) {
    expect((await prepareReferences(body, search)).targets).toEqual([ticket]);
  }
  const link = "[See #PS-123](https://example.com?a[]=b)";
  expect(await prepareReferences(link, search)).toEqual({ text: link, targets: [] });
});

test("a typed shorthand must be unique across provider pages", async () => {
  const text = "#PS-123";
  for (const ambiguous of [true, false]) {
    const result = await prepareReferences(text, async (_query, _signal, page) => {
      if (page?.cursors?.get("provider") === "next") return [{ resource: ticket }];
      page?.next.set("provider", "next");
      return ambiguous ? [{ resource: { ...ticket, id: "also-123" } }] : [];
    });
    expect(result.targets).toEqual(ambiguous ? [] : [ticket]);
    if (ambiguous) expect(result.text).toBe(text);
  }
});

test("an Activity line-start escape is Markdown syntax, an authored backslash remains literal", async () => {
  const text = "\\#PS-123";
  expect((await prepareReferences(text, search)).targets).toEqual([]);
  expect((await prepareReferences(text, search, new Map(), true)).targets).toEqual([ticket]);
  for (const literal of ["\\\\#PS-123", "code `\\#PS-123`", "    \\#PS-123"]) {
    expect(await prepareReferences(literal, search, new Map(), true)).toEqual({ text: literal, targets: [] });
  }
});

test("queue edits and recalled prompts restore only same-project links outside code", async () => {
  const uri = "pst://extension-resource/session/id?extensionId=pstdio&projectId=project";
  const link = `[#quick-lime](${uri})`;
  const other = link.replace("projectId=project", "projectId=other");
  const code = `\`${link}\``;
  const { text, selections } = editableReferenceText(`#quick-lime ${link} ${code} ${other}`, "project");
  expect(text).toBe(`#quick-lime #quick-lime ${code} ${other}`);
  expect(selections).toEqual({ "quick-lime:1": uri });
});

test("Activity emphasis preserves references without touching code, existing links or URL fragments", async () => {
  expect((await prepareReferences("**#PS-123**", search)).targets).toEqual([]);
  const literal = "`**#PS-123**` [**#PS-123**](https://example.com) https://example.com/*#PS-123";
  const result = await prepareReferences(`${literal} (**#PS-123**)`, search, new Map(), true);
  expect(result.text).toBe(`${literal} (**[#PS-123](${defaultPageResourceCodec.toUri(ticket)})**)`);
  expect(result.targets).toEqual([ticket]);
});

test.each([
  "[See #PS-123][ticket]\n\n[ticket]: https://example.com",
  "[See #PS-123][]\n\n[See #PS-123]: https://example.com",
  "[See #PS-123]\n\n[See #PS-123]: https://example.com",
  "[See [issue] #PS-123](https://example.com/a_(b))",
  "![See [issue] #PS-123][photo]\n\n[photo]: https://example.com/image",
])("existing Markdown links never become session references: %s", async (text) => {
  let queries = 0;
  const result = await prepareReferences(text, async () => {
    queries++;
    return [{ resource: ticket }];
  });
  expect(result).toEqual({ text, targets: [] });
  expect(queries).toBe(0);
});

test("only a mention outside a link consumes a selected alias or typed match", async () => {
  const link = "[See [issue] #PS-123][ticket]";
  const definition = "[ticket]: https://example.com";
  const picked = { ...ticket, id: "picked" };
  const result = await prepareReferences(
    `${link} #PS-123 #PS-123\n\n${definition}`,
    search,
    new Map([["ps-123:0", picked]]),
    true,
  );
  expect(result.text).toBe(
    `${link} [#PS-123](${defaultPageResourceCodec.toUri(picked)}) [#PS-123](${defaultPageResourceCodec.toUri(ticket)})\n\n${definition}`,
  );
  expect(result.targets).toEqual([picked, ticket]);
});

test("ordinary bracketed text still allows references", async () => {
  expect((await prepareReferences("[See #PS-123] for context", search)).targets).toEqual([ticket]);
});

test.each([
  String.raw`\( \verb| #PS-123 | \)`,
  String.raw`\[ \verb| #PS-123 | \]`,
  "\\[\n  #PS-123\n\\]",
  "$x + #PS-123$",
  "$$\n#PS-123\n$$",
])("math stays literal and a following mention keeps its original offset: %s", async (formula) => {
  expect(await prepareReferences(formula, search)).toEqual({ text: formula, targets: [] });
  const result = await prepareReferences(`${formula}\n\nSee #PS-123`, search);
  expect(result.text).toBe(`${formula}\n\nSee [#PS-123](${defaultPageResourceCodec.toUri(ticket)})`);
  expect(result.targets).toEqual([ticket]);
});

test("recalled drafts keep resource links inside display math intact", () => {
  const uri = "pst://extension-resource/session/id?extensionId=pstdio&projectId=project";
  const formula = `\\[\n[#quick-lime](${uri})\n\\]`;
  expect(editableReferenceText(formula, "project")).toEqual({ text: formula, selections: {} });
});
