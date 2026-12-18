import { expect, test } from "bun:test";
import { defaultPageResourceCodec, type ResourceRef } from "@pstdio/sdk/extensions";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { createWorkbench } from "../../model";
import { recordCreatedSession } from "../../renderers/chat/chat-references";
import { nativeChatSendHandlers } from "../../renderers/chat/native-chat-direct-send";
import { projectQueuedFollowUps, useNativeQueueEdits } from "../../renderers/chat/native-chat-queue";
import { resourceActivityOutbox } from "../resource-activity/resource-activity-outbox";
import { useResourceActivityComposer } from "../resource-activity/use-resource-activity-composer";
import { useComposerReferences } from "./composer-references";
import { createWorkbenchResourceLinksModule } from "./resource-links-module";
import type { ResourceLinksService } from "./resource-links-types";

const ticket = { projectId: "project", type: "ticket", id: "ticket", shorthand: "PS-123", extensionId: "planner" };
const report = { ...ticket, type: "report", shorthand: "RP-6", id: "report", extensionId: "reports" };
const sessionRef = { projectId: "project", type: "session", id: "created", extensionId: "pstdio" };
const draft = { values: {}, attachments: [] };
const checkRepeatedReferences = async (references: NonNullable<ReturnType<typeof useComposerReferences>>) => {
  const matches = await references.search("RP", new AbortController().signal);
  const reportPick = matches.find((item) => item.description === "report")!;
  expect(reportPick.select("")).toBe("#RP-6");
  expect(reportPick.select("#RP-6 and ")).toBe("#RP-6");
  const repeated = await references.prepare("#RP-6 and #RP-6");
  expect(repeated.targets).toEqual([report]);
  expect(repeated.text.split("pst://")).toHaveLength(3);
  references.prune("");
  const pick = matches.find((item) => item.description === "session")!;
  // The title-derived session alias and the report shorthand both read RP-6.
  const later = pick.select("");
  references.prune(`#R and ${later}`);
  const earlier = reportPick.select("");
  expect((await references.prepare(`${earlier} and ${later}`)).targets.map((ref) => ref.id)).toEqual([
    report.id,
    sessionRef.id,
  ]);
  references.prune("");
  const same = pick.select("");
  references.prune(`${same} `);
  references.beforePaste(0);
  const prepended = await references.prepare(`${same} ${same} `);
  expect(prepended.targets.map((ref) => ref.id)).toEqual([report.id, sessionRef.id]);
  references.prune("");
  const formatted = "**a** **b** **c** ";
  const before = formatted + pick.select(formatted);
  references.prune(before);
  references.beforePaste(before.length);
  const firstPost = references.captureActivity(`${before} #RP-6`);
  // The next post can use the same label while the first is still queued.
  const next = reportPick.select("");
  references.prune(next);
  const copied = await firstPost();
  expect(copied.targets.map((ref) => ref.id)).toEqual([sessionRef.id, report.id]);
  expect(references.picks(next).map((badge) => badge.target)).toEqual([defaultPageResourceCodec.toUri(report)]);
  references.prune("");
  const original = pick.select("original ");
  references.prune(`original ${original}`);
  references.prune(`${original} before original ${original}`);
  const inserted = await references.prepare(`${original} before original ${original}`);
  expect(inserted.text.startsWith("[#RP-6](pst://extension-resource/report/")).toBe(true);
  expect(inserted.targets.map((ref) => ref.id)).toEqual([report.id, sessionRef.id]);
  references.prune("");
  const chosen = pick.select("original ");
  references.prune(`original ${chosen}`);
  const appended = await references.prepare(`original ${chosen} then ${chosen}`);
  expect(appended.targets.map((ref) => ref.id)).toEqual([sessionRef.id, report.id]);
  references.prune("");
  const token = pick.select("See #RP-6 and ");
  const combined = await references.prepare(`See #RP-6 and ${token} then ${token}`);
  expect(references.picks(`See #RP-6 and ${token} then ${token}`)).toMatchObject([
    { offset: "See #RP-6 and ".length, text: token },
  ]);
  expect(combined.targets.map((target) => target.id)).toEqual([report.id, sessionRef.id]);
  expect(combined.text.endsWith(` then ${token}`)).toBe(true);
  references.prune("");
  expect((await references.prepare(token)).targets).toEqual([]);
  const restored = { offset: 0, text: token, target: pick.target };
  references.syncBadges(token, [restored]);
  references.syncBadges(token, []);
  expect(references.picks(token)).toEqual([]);
  references.syncBadges(token, [restored]);
  expect((await references.prepare(token)).targets.map((ref) => ref.id)).toEqual([sessionRef.id]);
  references.prune("");
  references.syncBadges(token, [
    { ...restored, target: pick.target?.replace("projectId=project", "projectId=elsewhere") },
  ]);
  expect(references.picks(token)).toEqual([]);
  const unchanged = pick.select("");
  references.prune(`${unchanged} and #RP-6`);
  expect((await references.prepare(`${unchanged} and #RP-`)).targets.map((item) => item.id)).toEqual([sessionRef.id]);
  references.prune("");
  const first = pick.select("");
  references.prune(`${first} and #RP-6`);
  references.prune("#RP-6");
  expect((await references.prepare("#RP-6")).targets).toEqual([report]);
};
const checkWorkspaceBadge = async (references: NonNullable<ReturnType<typeof useComposerReferences>>) => {
  const workspace = { ...sessionRef, type: "workspace", id: "workspace" };
  const source = "Compare #PS-123\\_A1 now";
  const badge = { offset: 8, text: "#PS-123_A1", target: defaultPageResourceCodec.toUri(workspace) };
  references.syncBadges(source, [badge]);
  expect(references.picks(source)).toMatchObject([badge]);
  const linkedWorkspace = await references.prepare(source);
  expect(linkedWorkspace.targets.map((ref) => ref.id)).toEqual([workspace.id]);
  expect(linkedWorkspace.text).toBe(`Compare [#PS-123_A1](${badge.target}) now`);
  references.prune("");
};

const checkFailedPicks = async (current: NonNullable<ReturnType<typeof useComposerReferences>>, prompt: string) => {
  const started = Promise.withResolvers<void>();
  const fail = Promise.withResolvers<never>();
  const existing = createChatSession({
    query: async () => ({}),
    action: () => {
      started.resolve();
      return fail.promise;
    },
  });
  const retryHandlers = nativeChatSendHandlers({
    host: {},
    session: existing,
    conversation: {},
    draft,
    resource: sessionRef,
    references: current,
    run: existing.run,
  });
  const first = current.recall(prompt);
  existing.changeDraft({ text: first });
  const rejected = retryHandlers.onSubmitMessage(first, []);
  await started.promise;
  const second = "Next #RP-6";
  current.syncBadges(second, [{ offset: 5, text: "#RP-6", target: defaultPageResourceCodec.toUri(report) }]);
  existing.changeDraft({ text: second });
  fail.reject(new Error("offline"));
  await expect(rejected).rejects.toThrow("offline");
  const returned = existing.getSnapshot().draft.text;
  expect(returned).toBe(`${first}\n\n${second}`);
  expect(current.picks(returned).map((badge) => badge.offset)).toEqual([6, first.length + 7]);
  expect((await current.prepare(returned)).targets.map((target) => target.id)).toEqual([sessionRef.id, report.id]);
  await existing.dispose();
};

const checkQueuedReceipt = async (
  references: NonNullable<ReturnType<typeof useComposerReferences>>,
  links: ResourceRef[][],
) => {
  for (const early of [false, true]) {
    const count = links.length;
    const queued = Promise.withResolvers<string>();
    const fail = Promise.withResolvers<never>();
    const session = createChatSession({
      initial: { streaming: true },
      query: async () => ({}),
      action: async (action) => {
        if (action.type !== "submit") throw new Error("Expected submit");
        queued.resolve(action.text);
        return fail.promise;
      },
    });
    const handlers = nativeChatSendHandlers({
      host: {},
      session,
      conversation: { streaming: true },
      draft,
      resource: sessionRef,
      references,
      run: session.run,
    });
    const sending = handlers.onSubmitMessage("Check #PS-123", []);
    const prompt = await queued.promise;
    const newer = "Next #PS-123";
    const target = defaultPageResourceCodec.toUri(report);
    if (!early) {
      // The next draft has the same label but a different, explicitly picked target.
      references.syncBadges(newer, [{ offset: 5, text: "#PS-123", target }]);
      session.changeDraft({ text: newer });
    }
    const receipt = () => session.accept({ revision: 1, snapshot: { queuedFollowUps: [{ id: "saved", prompt }] } });
    if (early) receipt();
    fail.reject(new Error("response lost"));
    await sending.catch(() => {});
    if (!early) {
      expect(links).toHaveLength(count);
      receipt();
      expect(session.getSnapshot().draft.text).toBe(newer);
      expect(references.picks(newer).map((badge) => badge.target)).toEqual([target]);
      references.prune("");
    }
    await Promise.resolve();
    expect(links.slice(count)).toEqual([[sessionRef, ticket]]);
    await session.dispose();
  }
};

test("only successful submissions link their own session and a failed link can retry without reposting", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const links: ResourceRef[][] = [];
  let reject = false;
  const service: ResourceLinksService = {
    search: async () => [{ resource: ticket }, { resource: report }, { resource: { ...sessionRef, label: "RP-6" } }],
    resolve: async () => [],
    list: async () => ({ items: [] }),
    subscribe: () => () => {},
    remove: async () => {},
    add: async (source, targets) => {
      if (reject) throw new Error("offline");
      links.push([source, ...targets]);
    },
  };
  workbench.registerModule(
    createWorkbenchResourceLinksModule({ canonicalize: (ref) => ref, createService: () => service }),
  );
  const activity = createMemoryActivity();
  const posts: string[] = [];
  let loseResult = false;
  const baseDraft = {};
  let queue!: ReturnType<typeof useNativeQueueEdits>;
  let current!: NonNullable<ReturnType<typeof useComposerReferences>>;
  let composer!: ReturnType<typeof useResourceActivityComposer>;
  const View = () => {
    queue = useNativeQueueEdits(draft);
    const active = queue.selectedKey ? queue.edits[queue.selectedKey]?.referenceDraft : baseDraft;
    current = useComposerReferences(workbench, ticket, active)!;
    composer = useResourceActivityComposer(
      workbench,
      {
        api: {
          ...activity,
          publish: async (resource, input) => {
            posts.push(input.body);
            const entry = await activity.publish(resource, input);
            if (loseResult) throw new Error("response lost");
            return posts.length === 1 ? entry : { ...entry, sessionId: "comment-session" };
          },
        },
        capabilities: { comments: true },
        watch: async () => {},
      },
      ticket,
    );
    return null;
  };
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<View />);
    });
    const prompt = "Check [#RP-6](pst://extension-resource/session/created?extensionId=pstdio&projectId=project)";
    expect(current.recall(prompt)).toBe("Check #RP-6");
    expect((await current.prepare("Check #RP-6")).text).toBe(prompt);
    current.recall("");
    const [queued] = projectQueuedFollowUps([{ id: "queued", prompt }], [], "project");
    expect(queued!.prompt).toBe("Check #RP-6");
    act(() => queue.selectEdit(queued!));
    expect(queue.selected?.prompt).toBe(prompt);
    expect((await current.prepare("Check #RP-6 again")).text).toBe(`${prompt} again`);
    act(() => queue.selectEdit(null));
    const choices = await current.search("RP", new AbortController().signal);
    const alias = choices.find((item) => item.description === "session")!.select("");
    act(() => queue.selectEdit({ id: "next", prompt: "Change this" }));
    expect((await current.prepare(alias)).targets).toEqual([report]);
    act(() => queue.selectEdit(null));
    expect((await current.prepare(alias)).targets.map((target) => target.id)).toEqual([sessionRef.id]);
    const post = async () => {
      await act(async () => {
        composer.changeDraft({ ...composer.draft, body: "See #RP-6", key: crypto.randomUUID() });
        await composer.publish();
      });
    };
    await post();
    expect(posts[0]).toContain("[#RP-6](pst://extension-resource/report/report?");
    expect(links).toEqual([]);
    const references = composer.references!;
    const suggestion = (await references.search("RP", new AbortController().signal)).find(
      (item) => item.description === "session",
    )!;
    await checkWorkspaceBadge(references);
    const aliasText = suggestion.select("");
    const markdown = `\\${aliasText}&#x20;`;
    references.prune(markdown);
    const prepared = await references.captureActivity(markdown)();
    expect(prepared.targets.map((item) => item.id)).toEqual([sessionRef.id]);
    expect(prepared.text.startsWith("[#RP-6](")).toBe(true);
    references.prune("");
    for (const delimiter of ["*", "**", "***"]) {
      const formatted = `${delimiter}${suggestion.select("")}${delimiter}`;
      references.prune(formatted);
      const linked = await references.captureActivity(formatted)();
      expect(linked.targets.map((item) => item.id)).toEqual([sessionRef.id]);
      expect(linked.text.startsWith(`${delimiter}[#RP-6](`)).toBe(true);
      expect(linked.text.endsWith(`)${delimiter}`)).toBe(true);
      references.prune("");
    }
    await checkRepeatedReferences(references);
    reject = true;
    await post();
    const retry = workbench.notifications.listNotifications()[0]!.actions![0]!;
    reject = false;
    await workbench.commands.executeCommand(retry.commandId, retry.args);
    expect(posts).toHaveLength(2);
    expect(links).toEqual([[{ ...sessionRef, id: "comment-session" }, report]]);
    const session = createChatSession({
      query: async () => ({}),
      action: async (action) => {
        if (action.type !== "submit") throw new Error("Expected submit");
        if (action.text.includes("reject")) throw new Error("rejected");
        recordCreatedSession(session, action.text, sessionRef);
        return { snapshot: { messages: [], streaming: false } };
      },
    });
    const handlers = nativeChatSendHandlers({
      host: {},
      session,
      conversation: {},
      draft,
      resource: { ...sessionRef, type: "session-draft", id: "draft" },
      references: composer.references,
      run: session.run,
      restoreFailedDraft: true,
    });
    await expect(handlers.onSubmitMessage("reject #PS-123", [])).rejects.toThrow("rejected");
    expect(session.getSnapshot().draft.text).toBe("reject #PS-123");
    expect(links).toHaveLength(1);
    await handlers.onSubmitMessage("Check #PS-123", []);
    expect(links[1]).toEqual([sessionRef, ticket]);
    for (const early of [true, false]) {
      const deliveryId = crypto.randomUUID();
      const count = links.length;
      const echo = () =>
        session.accept({
          revision: count + 1,
          snapshot: { messages: [{ id: deliveryId, role: "user", parts: [{ type: "text", text: "#PS-123" }] }] },
        });
      const direct = nativeChatSendHandlers({
        host: {
          steer: async () => {
            if (early) echo();
            return { status: "uncertain", deliveryId, message: "Unconfirmed" };
          },
        },
        session,
        conversation: { streaming: true, streamingStartedAt: 123, queueSteeringUnavailableReason: null },
        draft,
        resource: sessionRef,
        references,
        run: session.run,
      });
      await direct.onSubmitNow!("#PS-123", []);
      if (!early) {
        expect(links).toHaveLength(count);
        echo();
      }
      await Promise.resolve();
      expect(links[count]).toEqual([sessionRef, ticket]);
    }
    const available = service.search;
    loseResult = true;
    service.search = async () => [];
    await post();
    const committed = posts.at(-1);
    loseResult = false;
    service.search = available;
    const outbox = resourceActivityOutbox(workbench, ticket);
    const failed = outbox.get().find((item) => item.error)!;
    const attempts = posts.length;
    expect(composer.draft.body).toBe("");
    await act(async () => {
      await outbox.retry(failed.input.key);
    });
    expect(posts).toHaveLength(attempts + 1);
    expect(posts.at(-1)).toBe(committed);
    const waiting = Promise.withResolvers<void>();
    const originalSearch = service.search;
    service.search = async (...args) => {
      await waiting.promise;
      return originalSearch(...args);
    };
    session.changeDraft({ text: "#PS-123" });
    const sending = handlers.onSubmitMessage("#PS-123", []);
    session.changeDraft({ text: "" });
    session.changeDraft({ text: "#PS-123" });
    waiting.resolve();
    await sending;
    expect(session.getSnapshot().draft.text).toBe("#PS-123");
    const firstSend = handlers.onSubmitMessage("#PS-123", []);
    await expect(handlers.onSubmitMessage("second", [])).rejects.toThrow("Wait for the current message");
    await firstSend;
    await checkFailedPicks(current, prompt);
    await checkQueuedReceipt(current, links);
    await session.dispose();
  } finally {
    act(() => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
