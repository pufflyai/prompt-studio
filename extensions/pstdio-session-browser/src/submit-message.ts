import type { ChatRendererAction, ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import { sessionBrowser } from "../refs";
import { sessionResource, upgradeReviewAnchor } from "./resource";
import { selectedHarness, selectedWorkspace } from "./selection";

// Keep the full resource URL in the prompt, but use the visible label in the session list.
export const sessionPromptTitle = (text: string) =>
  text.replace(/\[(#[-\p{L}\p{N}_]+)\]\(pst(?:dio)?:\/\/extension-resource\/[^)\s]+\)/gu, "$1").slice(0, 100) ||
  "Session";

export const submitMessage = async (
  ctx: ExtensionContextBase,
  id: string | undefined,
  resource: ResourceRef | undefined,
  action: Extract<ChatRendererAction, { type: "submit" }>,
) => {
  if (/^\/(?:login|logout)(?:\s|$)/.test(action.text))
    throw new Error("Use the harness account control to sign in or out.");
  const harness = selectedHarness(action.values);
  const attachments = action.attachments.map((attachment) => ({ file_id: attachment.id }));
  if (id) {
    await ctx.sessions.followup({
      sessionId: id,
      prompt: action.text || undefined,
      attachments: action.questionResponse ? [] : attachments,
      harness,
      questionResponse: action.questionResponse,
    });
    return;
  }
  const created = await ctx.sessions.create({
    title: sessionPromptTitle(action.text),
    prompt: action.text,
    harness,
    workspaceId: selectedWorkspace(action.values),
    deviceId: typeof action.values.device === "string" && action.values.device ? action.values.device : undefined,
    attachments,
    anchors: upgradeReviewAnchor(ctx.projectId, resource),
  });
  // The host persists its guarded post-submit draft even after this placement unmounts.
  ctx.navigation.open({
    kind: "viewer",
    operation: "replace",
    from: resource,
    resource: sessionResource(created, ctx.projectId),
    page: sessionBrowser.pages.session,
  });
};
