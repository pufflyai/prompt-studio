import { expect, test } from "bun:test";
import { bookFixture } from "./model.fixture";
import { bookSectionTarget, ruleSelectionTarget, ruleTarget } from "./targets";

test("rule navigation retains book and chapter breadcrumbs for each selected rule", () => {
  const chapter = { id: 16, title: "Planner", group: "Extensions" as const };
  const first = ruleTarget("RBE 16.A.1", "Create tickets", "project", chapter);
  const next = ruleTarget("RBE 16.A.2", "Update tickets", "project", chapter);
  expect(first.resource.id).toBe("RBE 16.A.1");
  expect(next.resource.id).toBe("RBE 16.A.2");
  expect(next.parent.resource.id).toBe("16");
  expect(next.parent.resource.label).toBe("RBE16 Planner");
  expect(next.parent.parent.page.id).toBe("book");
});

test("selecting another rule replaces the current viewer instead of mounting another document", () => {
  const book = bookFixture();
  const source = { type: "requirement", id: book.rules[0].ref };
  const target = ruleSelectionTarget(book.rules[1], book.chapters[0], "project", book.rules[0], source);
  expect(target.kind).toBe("viewer");
  if (target.kind !== "viewer") throw new Error("Expected viewer replacement");
  expect(target.operation).toBe("replace");
  expect(target.from).toBe(source);
  expect(target.resource.id).toBe(book.rules[1].ref);
  expect(ruleSelectionTarget(book.rules[1], book.chapters[0], "project").kind).toBe("page");
});

test("the book moves as one page with five sections and shared actions", async () => {
  const { page, sections } = await import("./navigation");
  const { default: extension } = await import("../extension");
  expect(page.main).toMatchObject({ kind: "view", presentation: "page", view: sections.ref });
  expect(page.slots).toEqual([]);
  const book = extension.views.find((entry) => entry.id === sections.id);
  expect(book?.body).toMatchObject({
    kind: "tabs",
    default: "decisions",
    tabs: ["decisions", "ideas", "conflicts", "pending", "glossary"].map((id) => ({ id, view: { kind: "view", id } })),
  });
  const actions = book?.content?.find((item) => item.kind === "live");
  if (!actions?.query) throw new Error("Missing actions");
  const ctx = {
    settings: { get: async () => "book-workspace" },
    workspaces: {
      get: async (id: string) => ({
        id,
        rootPath: "/book",
        providerState: "ready",
        executionKind: "local",
        capabilities: { files: "write" },
      }),
    },
  };
  const items = await actions.query(ctx as never, {} as never);
  expect(JSON.stringify(items)).toContain("--workspace-id book-workspace");
});

test("glossary links and staged changes open the corresponding book section", () => {
  expect(bookSectionTarget("glossary", "panel")).toMatchObject({
    kind: "page",
    page: { id: "book" },
    tab: "glossary",
    params: { term: "panel" },
  });
  expect(bookSectionTarget("pending")).toMatchObject({ kind: "page", page: { id: "book" }, tab: "pending" });
});
