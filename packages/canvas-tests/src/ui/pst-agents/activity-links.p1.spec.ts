import { expect, type FrameLocator, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const ticket = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner-project";
const ticketPath = `/projects/planner-project/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticket)}`;

const hostCalls = async (preview: FrameLocator) =>
  JSON.parse((await preview.getByLabel("Host calls").textContent()) ?? "[]") as { kind: string; value: unknown }[];

test("expanding a long conversation keeps the revealed messages and header within reach", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-links.canvas.tsx#FollowAndReturn",
    undefined,
    380,
  );
  const expand = preview.getByRole("button", { name: "Show 28 additional messages" });
  const collapse = preview.getByRole("button", { name: "Collapse messages" });
  const latest = preview.locator('[data-activity-item="later-13"]').last();
  await expect(latest).toBeInViewport();
  await expand.click();
  await expect(preview.getByRole("button", { name: "Scroll to latest" })).toBeVisible();
  await expect(collapse).toBeInViewport();
  await expect(preview.locator('[data-activity-item="linked"][data-activity-part="prompt"]')).toBeInViewport();
  await collapse.click();
  await expect(latest).toBeInViewport();
  await expand.press("Enter");
  await expect(collapse).toBeFocused();
  await expect(preview.getByRole("button", { name: "Scroll to latest" })).toBeVisible();
  await expect(collapse).toBeInViewport();
});

// Critical risk: a ticket link in a Supervisor reply leaves the app or loses the reply on Back (PS-1542).
test("a Supervisor reply opens a ticket in another project through the host and Back restores the reply", async ({
  page,
}) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-links.canvas.tsx#FollowAndReturn",
  );
  // Each turn marks its prompt and its answer; the link is in the answer.
  const reply = preview.locator('[data-activity-item="linked"][data-activity-part="answer"]');
  const latest = preview.locator('[data-activity-item="later-13"]').last();
  // The link is initially hidden. Back must expand this same thread and reach the answer.
  await expect(latest).toBeInViewport();
  await expect(reply).toHaveCount(0);
  await preview.getByRole("button", { name: "Show 28 additional messages" }).click();
  await expect(reply).toHaveCount(1);
  // Prompt Studio links render as resource controls that the host opens, not as browser links.
  await reply.getByRole("button", { name: "PS-7", exact: true }).click();

  await expect(preview.getByText(`Opened ${ticketPath}`)).toBeVisible();
  expect(await hostCalls(preview)).toEqual([
    { kind: "params", value: { thread: "planning", reply: "linked", part: "answer" } },
    { kind: "navigate", value: ticketPath },
  ]);

  await preview.getByRole("button", { name: "Back", exact: true }).click();
  // Activity reads the newest page first and loads older pages until the reply is shown.
  // Its answer loads after its long prompt; Back waits for the answer.
  // The thread view and the reply return, not the latest message.
  await expect(preview.getByRole("button", { name: "← All activity" })).toBeVisible();
  await expect(reply.getByRole("button", { name: "PS-7", exact: true })).toBeInViewport();
  await expect(latest).not.toBeInViewport();

  // A right click on a full dashboard URL only opens the menu.
  const absolute = reply.getByRole("link", { name: /127\.0\.0\.1:19840/ });
  const before = (await hostCalls(preview)).length;
  await absolute.click({ button: "right" });
  await page.keyboard.press("Escape");
  await expect(preview.getByRole("button", { name: "← All activity" })).toBeVisible();
  expect(await hostCalls(preview)).toHaveLength(before);

  // A modified click on a full dashboard URL stays in the app as well.
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await absolute.click({ modifiers: [modifier] });
  await expect(preview.getByText(`Opened http://127.0.0.1:19840${ticketPath}`)).toBeVisible();
  const calls = await hostCalls(preview);
  expect(calls.filter((call) => call.kind === "popup")).toEqual([]);
  expect(calls.at(-1)).toEqual({ kind: "navigate", value: `http://127.0.0.1:19840${ticketPath}` });
});

test("Back to All Activity loads older pages until the saved reply is shown", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-links.canvas.tsx#FollowFromAllActivity",
  );
  const reply = preview.locator('[data-activity-item="linked"][data-activity-part="answer"]');
  await preview.getByRole("button", { name: "Show 28 additional messages" }).click();
  await reply.getByRole("button", { name: "PS-7", exact: true }).click();
  await expect(preview.getByText(`Opened ${ticketPath}`)).toBeVisible();
  // No thread was selected, so only the reply is saved.
  expect((await hostCalls(preview))[0]).toEqual({
    kind: "params",
    value: { thread: null, reply: "linked", part: "answer" },
  });

  await preview.getByRole("button", { name: "Back", exact: true }).click();
  // The first page arrives after mount and holds only newer messages.
  await expect(reply.getByRole("button", { name: "PS-7", exact: true })).toBeInViewport();
  await expect(preview.getByRole("button", { name: "← All activity" })).toHaveCount(0);
  await preview.getByRole("button", { name: "Collapse messages" }).click();
  await expect(reply).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Show 28 additional messages" })).toBeVisible();
});

test("opening a standalone Planner change clears the previous message target", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-links.canvas.tsx#FollowAndReturn",
  );
  await preview.locator('[data-activity-item="later-13"][data-activity-part="prompt"]').click();
  await preview.getByRole("button", { name: "Updated PS-7 · Tags" }).click();
  await expect(preview.getByRole("button", { name: "Back", exact: true })).toBeVisible();
  expect(await hostCalls(preview)).toEqual([
    { kind: "params", value: { thread: "planning", reply: null, part: null } },
    { kind: "navigate", value: ticket },
  ]);
});
