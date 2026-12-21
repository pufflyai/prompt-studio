import { expect, test } from "bun:test";
import { createActivityLinks } from "./activity-links";
import { restorableIds, restoredActivity, restoreStep } from "./use-activity-links";

const ticket = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner-project";
const page = `/projects/planner-project/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticket)}`;
const markdown = (source: string) => ({ source, origin: "markdown" as const });

const activityLinks = () => {
  const opened: string[] = [];
  const errors: string[] = [];
  const links = createActivityLinks(
    async (href) => {
      if (href.includes("deleted")) throw new Error("The configured resource opener is unavailable.");
      opened.push(href);
    },
    (message) => errors.push(message),
  );
  return { links, opened, errors };
};

test("Supervisor reply links to Prompt Studio pages and resources open through the host", async () => {
  const { links, opened, errors } = activityLinks();
  const dashboard = `http://127.0.0.1:19840${page}`;
  expect(await links.resolveResource!(markdown(page))).toEqual({ href: null });
  expect(await links.resolveResource!(markdown(ticket))).toEqual({ href: null });
  // Only the host knows its origin, so absolute /projects/ URLs go to it and keep a native href.
  expect(links.resolveHref(markdown(dashboard))).toBe(dashboard);
  for (const source of [page, ticket, dashboard]) await links.open(markdown(source));
  expect(opened).toEqual([page, ticket, dashboard]);

  await links.open(markdown(ticket.replace("PS-7", "deleted")));
  expect(errors).toEqual(["The configured resource opener is unavailable."]);
});

test("malformed and unsupported links in replies report why they cannot open", async () => {
  const { links, opened, errors } = activityLinks();
  for (const source of ["pst://extension-resourc/ticket/7", "notes/plan.md"]) {
    expect(await links.resolveResource!(markdown(source))).toBeNull();
    await links.open(markdown(source));
  }
  expect(opened).toEqual([]);
  expect(errors).toEqual(["This link scheme is unsupported.", expect.stringContaining("cannot open")]);
});

test("web links keep the document renderer's behavior", async () => {
  const { links, opened, errors } = activityLinks();
  for (const source of ["https://example.com/docs", "mailto:team@example.com"]) {
    expect(links.resolveHref(markdown(source))).toBeNull();
    expect(await links.resolveResource!(markdown(source))).toBeNull();
    await links.open(markdown(source));
  }
  expect(opened).toEqual([]);
  expect(errors).toEqual([]);
});

test("Back waits for the shown scope's first page before looking for the saved reply", () => {
  const page = { threadId: undefined, items: [{ id: "latest" }] };
  // All Activity has no thread; before the first page there is nothing to search yet.
  expect(restorableIds(undefined, undefined)).toBeUndefined();
  expect(restoreStep("linked", { ids: restorableIds(undefined, undefined), hasMore: false, failed: false })).toBe(
    "wait",
  );
  expect(restorableIds(page, undefined)).toEqual(["latest"]);
  // A page of another scope does not count.
  expect(restorableIds(page, "planning")).toBeUndefined();
  expect(restoreStep("linked", { ids: ["latest"], hasMore: true, failed: false })).toBe("load");
  expect(restoreStep("linked", { ids: ["latest", "linked"], hasMore: true, failed: false })).toBe("done");
  // A deleted reply stops at the oldest page.
  expect(restoreStep("linked", { ids: ["latest"], hasMore: false, failed: false })).toBe("done");
  expect(restoreStep(undefined, { ids: undefined, hasMore: true, failed: false })).toBe("done");
});

test("a failed older page pauses restoring until the person retries", () => {
  expect(restoreStep("linked", { ids: ["latest"], hasMore: true, failed: true })).toBe("wait");
  expect(restoreStep("linked", { ids: ["latest"], hasMore: true, failed: false })).toBe("load");
});

test.each([
  "opening",
  "post-first",
  "post-second",
  "answer",
])("Back restores the selected message within its turn (%s)", (part) => {
  expect(restoredActivity({ reply: "turn", part })).toMatchObject({ reply: "turn", part });
});
