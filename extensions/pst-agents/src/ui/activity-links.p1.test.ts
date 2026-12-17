import { expect, test } from "bun:test";
import { createActivityLinks } from "./activity-links";

const ticket = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner-project";
const page = `/projects/planner-project/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticket)}`;
const markdown = (source: string) => ({ source, origin: "markdown" as const });

test("Supervisor reply links to Prompt Studio pages and resources open through the host", async () => {
  const opened: string[] = [];
  const errors: string[] = [];
  const links = createActivityLinks(
    async (href) => {
      if (href.includes("deleted")) throw new Error("The configured resource opener is unavailable.");
      opened.push(href);
    },
    (message) => errors.push(message),
  );
  expect(await links.resolveResource!(markdown(page))).toEqual({ href: null });
  expect(await links.resolveResource!(markdown(ticket))).toEqual({ href: null });
  await links.open(markdown(page));
  await links.open(markdown(ticket));
  expect(opened).toEqual([page, ticket]);

  await links.open(markdown(ticket.replace("PS-7", "deleted")));
  expect(errors).toEqual(["The configured resource opener is unavailable."]);
});

test("web links and other Markdown links keep the document renderer's behavior", async () => {
  const opened: string[] = [];
  const links = createActivityLinks(
    async (href) => void opened.push(href),
    () => {},
  );
  for (const source of ["https://example.com", "mailto:team@example.com", "notes/plan.md"]) {
    expect(links.resolveHref(markdown(source))).toBeNull();
    expect(await links.resolveResource!(markdown(source))).toBeNull();
    await links.open(markdown(source));
  }
  expect(opened).toEqual([]);
});
