import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { nativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

// Critical: a passage action must let the person author a comment without losing its selection.
test("selected text opens an editable comment popover and publishes the authored text instantly", async ({
  page,
  request,
}) => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-selection-comments-"));
  const created = await request.post("/v1/projects", { data: folderProjectInput({ name: "Passage comments" }, root) });
  expect(created.ok()).toBe(true);
  const project = await created.json();
  try {
    const passage = "Discuss this passage";
    const body = `${passage} before changing it.`;
    const ticket = await createPlannerTicket(request, uiOrigin, project.id, {
      content: `# Review this passage\n\n${body}`,
    });
    const link = await executePlannerCommand<{ href: string }>(request, uiOrigin, project.id, "document-link", {
      id: ticket.id,
    });
    await page.goto(link.href);
    const editor = nativePublicTextEditor(page);
    await expect(editor).toContainText(body);
    const selectPassage = async () => {
      await editor.focus();
      await editor.evaluate((element, textToSelect) => {
        const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let text = walker.nextNode();
        while (text && !text.textContent?.includes(textToSelect)) text = walker.nextNode();
        if (!text) throw new Error(`Passage unavailable: ${textToSelect}`);
        const start = text.textContent!.indexOf(textToSelect);
        const range = element.ownerDocument.createRange();
        range.setStart(text, start);
        range.setEnd(text, start + textToSelect.length);
        const selection = element.ownerDocument.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      }, passage);
    };
    await selectPassage();
    const toolbar = page.locator(".floating-text-format-toolbar.active");
    await expect(toolbar.getByRole("button", { name: "Comment", exact: true })).toBeVisible();
    await toolbar.getByRole("button", { name: "Comment", exact: true }).click();
    const composer = page.getByRole("dialog", { name: "Comment on selection", exact: true });
    const input = composer.getByRole("textbox", { name: "Write a comment…", exact: true });
    await expect(input).toBeFocused();
    await input.fill("Clarify the retry behavior.");
    const receivedPost = Promise.withResolvers<void>();
    const releasePost = Promise.withResolvers<void>();
    await page.route(
      "**/activity/publish",
      async (route) => {
        receivedPost.resolve();
        await releasePost.promise;
        await route.fulfill({ status: 503, json: { error: "Temporarily unavailable" } });
      },
      { times: 1 },
    );
    // Posting is instant: the popover closes and Activity shows the comment while it saves.
    await composer.getByRole("button", { name: "Submit comment", exact: true }).click();
    await expect(composer).toHaveCount(0);
    const activity = page.getByLabel("Resource activity", { exact: true });
    const thread = activity.locator("article[data-activity-entry]").filter({
      has: page.getByText("Clarify the retry behavior.", { exact: true }),
    });
    await expect(thread).toBeVisible();
    await expect(thread).toContainText(passage);
    await receivedPost.promise;
    releasePost.resolve();
    // A failed save stays beside its comment with Retry; retrying reuses the key, so it cannot duplicate.
    await expect(thread.getByRole("alert")).toContainText("Message not sent");
    await thread.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(thread.getByRole("alert")).toHaveCount(0);
    await expect(thread.getByRole("button", { name: "Reply", exact: true })).toBeAttached();
    await expect(activity.locator("article[data-activity-entry]")).toHaveCount(1);
    await expect(editor).toContainText(body);

    // A thread reply must never consume or redirect the independent top-level draft.
    const commentInput = activity.getByRole("textbox", { name: "Leave a comment…", exact: true });
    await commentInput.fill("Keep my top-level draft.");
    await thread.getByRole("button", { name: "Reply", exact: true }).click();
    const replyPopover = page.getByRole("dialog", { name: "Reply", exact: true });
    const replyInput = replyPopover.getByRole("textbox", { name: "Leave a reply…", exact: true });
    await expect(replyInput).toBeFocused();
    const target = await createPlannerTicket(request, uiOrigin, project.id, { content: "# Discuss keyboard handling" });
    await replyInput.pressSequentially("Compare #keybo");
    const option = page.getByRole("option", { name: /Discuss keyboard handling/ });
    await expect(option).toBeVisible();
    await option.click({ delay: 100 });
    await expect(replyInput.locator("[data-resource-reference]")).toHaveText(`#${target.shorthand}`);
    await page.keyboard.press("Escape");
    await expect(replyPopover).toHaveCount(0);
    await thread.getByRole("button", { name: "Continue reply", exact: true }).click();
    await expect(replyInput.locator("[data-resource-reference]")).toHaveText(`#${target.shorthand}`);
    await replyInput.fill("Clarify the timeout budget.");
    const receivedReply = Promise.withResolvers<void>();
    const releaseReply = Promise.withResolvers<void>();
    await page.route(
      "**/activity/publish",
      async (route) => {
        receivedReply.resolve();
        await releaseReply.promise;
        await route.fulfill({ status: 503, json: { error: "Temporarily unavailable" } });
      },
      { times: 1 },
    );
    await replyPopover.getByRole("button", { name: "Submit reply", exact: true }).click();
    await expect(replyPopover).toHaveCount(0);
    await expect(thread.getByText("Clarify the timeout budget.", { exact: true })).toBeVisible();
    await receivedReply.promise;
    try {
      await expect(commentInput).toHaveText("Keep my top-level draft.");
      await commentInput.fill("Independent top-level draft.");
    } finally {
      releaseReply.resolve();
    }
    await expect(thread.getByRole("alert")).toContainText("Message not sent");
    await thread.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(thread.getByRole("alert")).toHaveCount(0);
    await expect(thread.getByText("Clarify the timeout budget.", { exact: true })).toBeVisible();
    await expect(commentInput).toHaveText("Independent top-level draft.");

    // Sending never waits: the composer clears at once while the earlier comment is still saving,
    // and comments save in send order so they keep their places once saved.
    const firstReceived = Promise.withResolvers<void>();
    const releaseFirst = Promise.withResolvers<void>();
    await page.route(
      "**/activity/publish",
      async (route) => {
        firstReceived.resolve();
        await releaseFirst.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await activity.getByRole("button", { name: "Submit comment", exact: true }).click();
    await expect(commentInput).toHaveText("");
    await firstReceived.promise;
    await commentInput.fill("A second comment right away.");
    await activity.getByRole("button", { name: "Submit comment", exact: true }).click();
    await expect(commentInput).toHaveText("");
    const roots = activity.locator("article[data-activity-entry]");
    await expect(roots).toHaveCount(3);
    releaseFirst.resolve();
    await expect(roots.nth(1)).toContainText("Independent top-level draft.");
    await expect(roots.nth(2)).toContainText("A second comment right away.");
    await expect(roots.nth(2).getByRole("button", { name: "Reply", exact: true })).toBeAttached();
    await expect(roots.nth(1).getByRole("button", { name: "Reply", exact: true })).toBeAttached();
    await expect(roots).toHaveCount(3);
    await expect(activity.getByRole("alert")).toHaveCount(0);
    await expect(thread.getByText("Independent top-level draft.", { exact: true })).toHaveCount(0);

    await commentInput.pressSequentially("#keybo");
    await expect(page.getByRole("option", { name: /Discuss keyboard handling/ })).toBeVisible();
    await commentInput.press("Enter");
    await expect(commentInput.locator("[data-resource-reference]")).toHaveText(`#${target.shorthand}`);
    await commentInput.press("Enter");
    await expect(activity.getByRole("button", { name: `#${target.shorthand}`, exact: true })).toBeVisible();

    await expect(commentInput).toHaveText("");
    await commentInput.click();
    await commentInput.pressSequentially(`Typed #${target.shorthand}`);
    await expect(page.getByRole("option", { name: /Discuss keyboard handling/ })).toBeVisible();
    await commentInput.press("Enter");
    await expect(page.locator("[data-reference-menu]")).toBeHidden();
    await expect(commentInput).toContainText(`Typed #${target.shorthand}`);
    await commentInput.press("Enter");
    await expect(activity.getByRole("button", { name: `#${target.shorthand}`, exact: true })).toHaveCount(2);
    await selectPassage();
    const ask = toolbar.getByRole("button", { name: "Ask agent", exact: true });
    await expect(ask).toBeVisible();
    const sessionsBefore = await (await request.get(`/v1/projects/${project.id}/sessions`)).json();
    await ask.click();
    const side = page.locator('[data-workbench-region="side"]');
    const question = side.locator('[contenteditable="true"]').filter({ hasText: passage });
    await expect(question).toBeVisible();
    await expect(question).toContainText("About this passage");
    await question.press("End");
    await question.pressSequentially("What should we clarify?");
    await expect(question).toContainText("What should we clarify?");
    const sessionsAfter = await (await request.get(`/v1/projects/${project.id}/sessions`)).json();
    expect(sessionsAfter).toEqual(sessionsBefore);
  } finally {
    await request.delete(`/v1/projects/${project.id}`).catch(() => undefined);
    rmSync(root, { recursive: true, force: true });
  }
});
