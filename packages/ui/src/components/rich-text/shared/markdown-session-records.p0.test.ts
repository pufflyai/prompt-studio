import { expect, test } from "bun:test";
import * as Y from "yjs";
import { markdownSessionFixture } from "./markdown-session.test-fixture";
import { createMarkdownSessionDocument } from "./markdown-session-document";
import { createMarkdownTableDraft } from "./markdown-table-draft";

for (const root of ["t", "content"])
  test(`Records Markdown uses the admitted writer across editing, undo and composition with a peer on ${root}`, async () => {
    const f = await markdownSessionFixture(root === "t" ? true : "converted");
    const binding = createMarkdownSessionDocument(f.session);
    try {
      expect(binding.text.toString()).toBe("source");
      binding.write("source A");
      await f.session.flush();
      expect(f.document.getText(root).toString()).toBe("source A");
      binding.setComposing(true);
      binding.write("source A 編");
      f.remote((t) => t.insert(0, "peer "));
      binding.write("source A 編集");
      await binding.setComposing(false);
      expect(binding.text.toString()).toBe("peer source A 編集");
      expect(f.draftOpens.length).toBe(1);
      binding.undo();
      expect(binding.text.toString()).toBe("peer source A");
      binding.redo();
      await f.session.flush();
      expect(f.document.getText(root).toString()).toBe("peer source A 編集");
      expect([...f.document.share.keys()]).toEqual(root === "t" ? ["t"] : ["content", "text-seeds"]);
      expect(f.frames.flatMap((frame) => Y.decodeUpdate(frame).structs.map((s) => s.id.client))).toEqual([
        2 ** 45,
        2 ** 45,
      ]);
    } finally {
      binding.destroy();
      await f.dispose();
    }
  });

test("a Records table draft keeps a failed preview and retries without losing a peer's other cell", async () => {
  const initial = "| A | B |\n| --- | --- |\n| left | right |";
  const f = await markdownSessionFixture(true, initial);
  const binding = createMarkdownSessionDocument(f.session);
  try {
    const edit = createMarkdownTableDraft({ binding, tableIndex: 0, rowIndex: 1, columnIndex: 0, value: "left" });
    edit.update("new");
    f.remote((t) => t.insert(t.toString().indexOf("right"), "peer "));
    f.rejectDraft("source_unavailable");
    edit.commit("new");
    edit.dispose();
    await expect(binding.retry()).rejects.toMatchObject({ code: "source_unavailable" });
    expect(binding.text.toString()).toContain("| new | right |");
    f.rejectDraft(undefined);
    await binding.retry();
    expect(binding.text.toString()).toContain("| new | peer right |");
    binding.undo();
    await f.session.flush();
    expect(f.document.getText("t").toString()).toContain("| left | peer right |");
  } finally {
    binding.destroy();
    await f.dispose();
  }
});

test("remounting the Records renderer keeps its writer and pending local history", async () => {
  const f = await markdownSessionFixture(true);
  const first = createMarkdownSessionDocument(f.session);
  first.write("source A");
  first.destroy();
  const second = createMarkdownSessionDocument(f.session);
  try {
    expect(second.text.doc?.isDestroyed).toBe(false);
    second.write("source AB");
    await f.session.flush();
    expect(f.document.getText("t").toString()).toBe("source AB");
    expect(new Set(f.frames.flatMap((frame) => Y.decodeUpdate(frame).structs.map((s) => s.id.client)))).toEqual(
      new Set([2 ** 45]),
    );
  } finally {
    second.destroy();
    await f.dispose();
  }
});
