import { expect, spyOn } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defaultPageResourceCodec } from "pst-api-contracts";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testLegacyProjectHome as testSessionsHome, testWithProjectFixture } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createActivityApi } from "../extensions/command-environment/activity";
import { createResourcesApi } from "../extensions/command-environment/resources";
import { executeProjectExtensionCommand } from "../extensions/execute-project-extension-command";
import { legacyStorage } from "../legacy-storage";
import { createResourceActivityApi } from "./resource-activity-api";
import { createResourceActivityStore } from "./resource-activity-store";
import { streamResourceActivity } from "./resource-activity-stream";
import { createResourceChanges } from "./resource-changes";

const setupActivity = async (app: EndpointApp, root: string) => {
  const project = await app.deps.projectService.create({ name: "Activity" });
  const sourcePath = join(root, "owner");
  mkdirSync(sourcePath);
  const manifest = {
    name: "activity-test",
    publisher: "example",
    version: "1.0.0",
    main: "extension.ts",
    engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
  };
  writeFileSync(join(sourcePath, "package.json"), JSON.stringify(manifest));
  writeFileSync(
    join(sourcePath, "extension.ts"),
    `export default {
      commands:[
        {id:"resolve",title:"Resolve",ref:{kind:"command",id:"resolve"},run(ctx,p){return p.resources.filter(r=>r.id!=="missing").map(resource=>({resource}));}},
        {id:"authorize",title:"Authorize",ref:{kind:"command",id:"authorize"},run(ctx,p){
          if (p.resource.id === "resolve-unavailable" && p.operation === "resolve") throw new Error("Resolve check unavailable");
          return {allowed:p.resource.id!=="private" && (p.resource.id!=="readonly" || p.operation==="read") && (p.resource.id!=="write-only" || p.operation!=="read") && (p.resource.id!=="discussion-only" || p.operation!=="resolve"),reason:"Private resource"};
        }},
        {id:"heads",title:"Heads",ref:{kind:"command",id:"heads"},run(ctx,p){if(p.resources.some(r=>r.id==="unavailable"))throw new Error("Owner temporarily unavailable");return p.resources.map(resource=>({resource,stamp:{lineage:"publication",revision:"2"}}));}},
        {id:"read",title:"Edition",ref:{kind:"command",id:"read"},run(){return {content:"Edition one",stamp:{lineage:"publication",revision:"1"}};}},
        {id:"context",title:"Context",ref:{kind:"command",id:"context"},run(){return {text:"Resource snapshot"};}}
      ],
      harnesses:[{id:"agent",ref:{kind:"harness",id:"agent"},label:"Agent",cwdRequirement:"optional",detect:()=>({available:true}),capabilities:()=>[],listModels:()=>[{id:"model"}],start:()=>({done:Promise.resolve({status:"completed"}),stop:()=>{}}),resume:()=>({done:Promise.resolve({status:"completed"}),stop:()=>{}})}],
      resourceKinds:[{id:"ticket",ref:{kind:"resource-kind",id:"ticket"},changes:{heads:{kind:"command",id:"heads"},read:{kind:"command",id:"read"}},activity:{comments:true,changes:true,outcomes:true},resolveMany:{kind:"command",id:"resolve"},authorizeActivity:{kind:"command",id:"authorize"},activityContext:{kind:"command",id:"context"}},
        {id:"note",ref:{kind:"resource-kind",id:"note"},activity:{comments:true},resolveMany:{kind:"command",id:"resolve"}},
        {id:"silent",ref:{kind:"resource-kind",id:"silent"},resolveMany:{kind:"command",id:"resolve"}}]
    };`,
  );
  const enabled = await app.deps.extensionService.enableInstalledSourceForProject({
    projectId: project.id,
    sourcePath,
    sourceKind: "local_path",
    name: manifest.name,
    installName: manifest.name,
    extensionId: "example.activity-test",
    displayName: "Activity test",
    manifest,
  });
  const ref = { projectId: project.id, extensionId: "example.activity-test", type: "ticket", id: "one" };
  return { app, root, project, enabled, ref };
};
const testActivity = testWithProjectFixture(setupActivity);
type Fixture = Awaited<ReturnType<typeof setupActivity>>;
testActivity(
  "typing requires comment access and reaches the live resource without writing history",
  async ({ app, project, ref }) => {
    const resource = { ...ref, id: "typing" };
    const signal = { participantId: crypto.randomUUID(), thread: null, active: true };
    const send = (id: string) =>
      app.app.request(`/v1/projects/${project.id}/activity/typing`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resource: { ...resource, id }, signal }),
      });
    const ready = Promise.withResolvers<void>();
    const received = Promise.withResolvers<unknown>();
    let close = () => {};
    const watching = streamResourceActivity(
      app.deps,
      { project_id: project.id, resource },
      {
        aborted: false,
        sleep: async () => {},
        onAbort: (callback) => {
          close = callback;
        },
        write: async (event, data) => {
          if (event === "activity_ready") ready.resolve();
          if (event === "activity_typing") received.resolve(data);
        },
      },
    );
    try {
      await ready.promise;
      expect((await send("readonly")).status).toBe(400);
      expect((await send(resource.id)).status).toBe(200);
      expect(await received.promise).toMatchObject({ ...signal, name: expect.any(String) });
      expect((await createResourceActivityApi(app.deps, { projectId: project.id }).query({ resource })).items).toEqual(
        [],
      );
    } finally {
      close();
      await watching;
    }
  },
);

testActivity(
  "only an observed edition establishes a baseline and a newer edition remains changed",
  async ({ app, project, ref }) => {
    const api = createResourceChanges(app.deps, project.id);
    const [first] = await api.query([ref, ref, { ...ref, id: "missing" }, { ...ref, type: "silent" }]);
    expect(first).toMatchObject({ resource: ref, changedSinceSeen: false });
    const observation = await api.read(ref);
    expect(observation.content).toBe("Edition one");
    expect((await api.query([ref]))[0]?.changedSinceSeen).toBe(false);
    expect((await api.acknowledge(observation.receipt)).changedSinceSeen).toBe(true);
    expect((await api.acknowledge(observation.receipt)).changedSinceSeen).toBe(true);
    await expectRejection(api.acknowledge(observation.receipt, { ...ref, id: "other" })).toThrow("different resource");
    await expectRejection(api.read({ ...ref, id: "missing" })).toThrow("unavailable");
    await expectRejection(api.query(Array.from({ length: 51 }, () => ref))).toThrow();
  },
);

testActivity("a provider failure cannot masquerade as successful deletion", async ({ app, project, ref }) => {
  const api = createResourceChanges(app.deps, project.id);
  await expectRejection(api.query([ref, { ...ref, id: "unavailable" }])).toThrow("temporarily unavailable");
});

testActivity(
  "a device-qualified ref cannot read or acknowledge a colliding local resource",
  async ({ app, project, ref }) => {
    const api = createResourceChanges(app.deps, project.id);
    const device = { ownerId: "other", id: "other-device", name: "Other device" };
    await expectRejection(api.read({ ...ref, device })).toThrow("device");
    await expectRejection(api.query([{ ...ref, device }])).toThrow("device");
  },
);

testActivity(
  "an existing viewer cannot mint an observation for a replacement account",
  async ({ app, project, ref }) => {
    let accountId = "alice";
    const deps = {
      ...app.deps,
      accountService: {
        ...app.deps.accountService,
        status: async () => {
          const captured = accountId;
          return {
            ...(await app.deps.accountService.status()),
            login: {
              managerOrigin: "https://manager.test",
              relayOrigin: "https://relay.test",
              deviceId: "device",
              accountId: captured,
            },
          };
        },
      },
    };
    const viewer = createResourcesApi(deps, { projectId: project.id, extensionId: ref.extensionId });
    accountId = "bob";
    await expectRejection(viewer.observeChange!(ref, { lineage: "publication", revision: "1" })).toThrow(
      "Reader changed",
    );
  },
);

testSessionsHome(
  "the Sessions entry reports unseen conversation changes until the reader sees or archives them",
  async ({ open, root }) => {
    const app = await open();
    try {
      await app.startupSettled;
      const { project } = await setupActivity(app, root);
      const sourcePath = resolve(import.meta.dir, "../../../../../extensions/pstdio-session-browser");
      const manifest = await Bun.file(join(sourcePath, "package.json")).json();
      await app.deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        sourcePath,
        sourceKind: "local_path",
        name: manifest.name,
        installName: manifest.name,
        extensionId: "pstdio.session-browser",
        displayName: "Sessions",
        manifest,
      });
      const session = await app.deps.sessionService.create({
        project_id: project.id,
        title: "A conversation",
        agent: "example.activity-test.harness.agent",
      });
      const resource = { type: "session", extensionId: "pstdio", projectId: project.id, id: session.id };
      const api = createResourceChanges(app.deps, project.id);
      const navigationItem = "pstdio.session-browser.navigation-item.sessions";
      expect(await api.forNavigationItem(navigationItem)).toBe(false);
      expect(await api.query([resource])).toMatchObject([{ changedSinceSeen: false, stamp: { revision: "0" } }]);
      const rendered = await executeProjectExtensionCommand(app.deps, {
        commandId: "pstdio.session-browser.view.conversation.chat.query",
        projectId: project.id,
        body: { resource, source: "dashboard", params: { renderer: { resource } } },
      });
      if (!rendered.outcome.ok) throw Error(rendered.outcome.reason);
      const snapshot = rendered.outcome.value as { messages: unknown[]; observedChange: string };
      expect(snapshot.messages).toEqual([]);
      const receipt = snapshot.observedChange;
      expect(typeof receipt).toBe("string");
      expect((await api.acknowledge(receipt, resource)).changedSinceSeen).toBe(false);
      const observed = await api.read(resource);
      expect(observed.content).toMatchObject({ messages: [] });
      await api.acknowledge(observed.receipt, resource);
      await app.deps.sessionService.update(session.id, { title: "Renamed" });
      expect((await api.query([resource]))[0]?.changedSinceSeen).toBe(false);
      await app.deps.sessionService.update(session.id, { contentEvent: { kind: "input", id: "question" } });
      const [unseen] = await api.query([resource]);
      expect(unseen?.changedSinceSeen).toBe(true);
      for (let i = 0; i < 50; i++) {
        await app.deps.sessionService.create({
          project_id: project.id,
          title: `Newer conversation ${i + 1}`,
          agent: "example.activity-test.harness.agent",
        });
      }
      expect(await api.forNavigationItem(navigationItem)).toBe(true);
      expect((await api.acknowledge(observed.receipt, resource)).changedSinceSeen).toBe(true);
      expect(await api.forNavigationItem(navigationItem)).toBe(true);
      const viewer = createResourcesApi(app.deps, { projectId: project.id, extensionId: "pstdio.session-browser" });
      const latestReceipt = await viewer.observeChange!(resource, unseen!.stamp);
      await api.acknowledge(latestReceipt, resource);
      expect(await api.forNavigationItem(navigationItem)).toBe(false);
      await app.deps.sessionService.update(session.id, { contentEvent: { kind: "input", id: "another question" } });
      expect(await api.forNavigationItem(navigationItem)).toBe(true);
      await app.deps.sessionService.archive(session.id);
      expect(await api.forNavigationItem(navigationItem)).toBe(false);
    } finally {
      await app.close();
    }
  },
);

testActivity(
  "command changes preserve human UI authors without misattributing CLI and automation",
  async ({ app, project, ref }) => {
    const sources = await app.deps.extensionService.listEnabledSourcesForProject(project.id);
    const enabledSource = sources.find((source) => source.installedSource.extension_id === ref.extensionId)!;
    for (const [source, type] of [
      ["dashboard", "user"],
      ["command-panel", "user"],
      ["cli", "system"],
      ["automation", "system"],
    ] as const) {
      const api = createActivityApi(app.deps, { projectId: project.id, enabledSource, source });
      const entry = await api.publish(
        { ...ref, id: "authors" },
        { key: source, kind: "change", body: "changed status" },
      );
      expect(entry.author.type).toBe(type);
    }
  },
);

testActivity(
  "work without a Git commit can be handed in and independently reviewed",
  async ({ app, project, root, ref }) => {
    const folderRef = { ...ref, id: "folder-work" };
    const workspace = await app.deps.workspaceService.createStandalone({
      project_id: project.id,
      name: "Folder work",
      root_path: join(root, "folder-work"),
    });
    const create = (title: string) =>
      app.deps.sessionService.create({ project_id: project.id, title, agent: "test", status: "completed" });
    const [session, reviewer] = await Promise.all([create("Implementer"), create("Reviewer")]);
    await app.deps.workspaceSessionService.link(workspace.id, session.id);
    await app.deps.workspaceSessionService.link(workspace.id, reviewer.id);
    const commit = { workspaceId: workspace.id, sessionId: reviewer.id, headSha: "a".repeat(40), revision: 1 };
    const implementer = createResourceActivityApi(app.deps, { projectId: project.id, sessionId: session.id });
    const folderReviewer = createResourceActivityApi(app.deps, { projectId: project.id, sessionId: reviewer.id });
    const handIn = await implementer.publish(folderRef, {
      key: "folder-implementation",
      kind: "implementation",
      body: "Done in the project folder",
    });
    expect(handIn.author.id).toBe(session.id);
    await expectRejection(
      folderReviewer.publish(folderRef, {
        key: "folder-review-with-commit",
        kind: "review",
        body: "Passed",
        revision: commit,
        implementationId: handIn.id,
        verdict: "passed",
      }),
    ).toThrow("exact");
    const review = await folderReviewer.publish(folderRef, {
      key: "folder-review",
      kind: "review",
      body: "Passed",
      implementationId: handIn.id,
      verdict: "passed",
    });
    expect(review.author.id).toBe(reviewer.id);
  },
);

testActivity("each finding in a review can have its own reply and resolution", async ({ app, project, ref }) => {
  const resource = { ...ref, id: "finding-discussion" };
  const author = createResourceActivityApi(app.deps, { projectId: project.id });
  const reviewer = createResourceActivityApi(app.deps, { projectId: project.id, extensionId: ref.extensionId });
  const implementation = await author.publish(resource, { key: "hand-in", kind: "implementation", body: "Ready" });
  const review = await reviewer.publish(resource, {
    key: "initial-review",
    kind: "review",
    body: "Two findings",
    verdict: "changes_requested",
    implementationId: implementation.id,
    findings: [
      { severity: "minor", body: "First finding" },
      { severity: "minor", body: "Second finding" },
    ],
  });
  const replyToFinding = (findingIndex: number) => ({
    key: `response-${findingIndex}`,
    kind: "comment" as const,
    body: "Addressed",
    reviewFinding: { reviewId: review.id, index: findingIndex },
  });
  const first = await author.publish(resource, replyToFinding(0));
  const second = await author.publish(resource, replyToFinding(1));
  await expectRejection(author.publish(resource, replyToFinding(2))).toThrow("finding");
  await expectRejection(author.publish({ ...resource, id: "different-resource" }, replyToFinding(0))).toThrow(
    "finding",
  );
  await reviewer.publish(resource, { key: "first-reply", kind: "comment", body: "Verified", replyToId: first.id });
  await author.resolve(resource, first.id, true);

  expect(await author.get(resource, first.id)).toMatchObject({
    resolved: true,
    quote: "Finding 1 · First finding",
    reviewFinding: { reviewId: review.id, index: 0 },
  });
  expect(await author.get(resource, second.id)).toMatchObject({
    resolved: false,
    quote: "Finding 2 · Second finding",
    reviewFinding: { reviewId: review.id, index: 1 },
  });
  expect(await author.get(resource, review.id)).toMatchObject({ verdict: "changes_requested" });
});

testActivity(
  "posting a discussion that quotes a review finding also requires read access",
  async ({ app, project, ref }) => {
    const resource = { ...ref, id: "write-only" };
    const author = createResourceActivityApi(app.deps, { projectId: project.id });
    const reviewer = createResourceActivityApi(app.deps, { projectId: project.id, extensionId: ref.extensionId });
    const implementation = await author.publish(resource, { key: "hand-in", kind: "implementation", body: "Ready" });
    const review = await reviewer.publish(resource, {
      key: "review",
      kind: "review",
      body: "Request changes",
      verdict: "changes_requested",
      implementationId: implementation.id,
      findings: [{ severity: "minor", body: "Private finding" }],
    });
    await expectRejection(
      author.publish(resource, {
        key: "finding",
        kind: "comment",
        body: "Response",
        reviewFinding: { reviewId: review.id, index: 0 },
      }),
    ).toThrow("Private resource");
    expect((await author.publish(resource, { key: "comment", kind: "comment", body: "Note" })).body).toBe("Note");
  },
);

testActivity(
  "Activity checks owner capabilities and permissions and excludes sessions",
  async ({ app, project, ref }) => {
    const api = createResourceActivityApi(app.deps, { projectId: project.id });
    expect(await api.capabilities({ ...ref, type: "silent" })).toBeNull();
    expect(
      await api.capabilities({ type: "session", id: "one", projectId: project.id, extensionId: "pstdio" }),
    ).toBeNull();
    expect(await api.capabilities({ ...ref, type: "note" })).toEqual({ comments: true, resolve: true });
    expect(await api.capabilities({ ...ref, id: "discussion-only" })).toMatchObject({ comments: true, resolve: false });
    expect(await api.capabilities({ ...ref, id: "resolve-unavailable" })).toMatchObject({
      comments: true,
      resolve: false,
    });
    await expectRejection(api.query({ resource: { ...ref, id: "private" } })).toThrow("Private");
    await expectRejection(api.query({ resource: { ...ref, id: "missing" } })).toThrow("not found");
    await expectRejection(api.query({ resource: { ...ref, projectId: "another-project" } })).toThrow("another project");
    await expectRejection(api.publish(ref, { key: "change", kind: "change", body: "Changed" })).toThrow("owner");
  },
);

const activityStore = (app: EndpointApp, projectId: string) =>
  app.deps.extensionApiMode.storage === "records"
    ? app.deps.resourceActivityStore!(projectId)
    : createResourceActivityStore(legacyStorage(app.deps), projectId);

const seedTickets = async ({ app, project, ref }: Fixture) => {
  const records = app.deps.recordsService;
  if (!records) return;
  const owner = { projectId: project.id, ownerId: ref.extensionId };
  await records.registerKinds({ ...owner, kinds: { ticket: { refs: "links" } } });
  await records.forOwner(owner).commit({
    operationId: "create-tickets",
    edits: [ref.id, "early", "referenced", "sample"].map((id) => ({ id, kind: "ticket", replace: { title: id } })),
  });
};

const publishEarlyReplies = async (
  ref: Fixture["ref"],
  api: ReturnType<typeof createResourceActivityApi>,
  handoffId: string,
  otherId: string,
  sample: typeof ref,
) => {
  const early = { ...ref, id: "early" };
  const unknown = { ...ref, type: "undeclared" };
  const missing = { ...ref, extensionId: "example.missing" };
  const earlyBody = [early, unknown, missing]
    .map((target) => `[#T-4](${defaultPageResourceCodec.toUri(target)})`)
    .join(" ");
  // An embedded run of backticks is code. A longer closing fence lets real links resume.
  const example = `[#T-3](${defaultPageResourceCodec.toUri(sample)})`;
  const body = ["```js", "const fence = '```';", example, "````", earlyBody].join("\n");
  await api.publish(ref, { key: "early", kind: "comment", replyToId: handoffId, body });
  await api.publish(ref, {
    key: "other",
    kind: "comment",
    replyToId: otherId,
    body: `[#T-3](${defaultPageResourceCodec.toUri(sample)})`,
  });
  return { early, unknown, missing };
};
const observeHandoff = (
  app: EndpointApp,
  ref: Fixture["ref"],
  api: ReturnType<typeof createResourceActivityApi>,
  rootId: string,
  earlyId: string,
) => {
  const service = app.deps.resourceLinksService;
  const add = service.add.bind(service);
  let duringLink: string | undefined;
  const writing = spyOn(service, "add").mockImplementation(async (...args) => {
    if (args[1].some((anchor) => anchor.id === earlyId) && !duringLink) {
      duringLink = (
        await api.publish(ref, { key: "concurrent", kind: "comment", replyToId: rootId, body: "Concurrent reply" })
      ).sessionId;
    }
    return add(...args);
  });
  return { dispose: () => writing.mockRestore(), session: () => duringLink };
};

testActivity("large discussion text survives resolution", async ({ app, project, ref }) => {
  const api = createResourceActivityApi(app.deps, { projectId: project.id });
  const longBody = "Evidence 📎 ".repeat(85000);
  const long = await api.publish(ref, { key: "large-comment", kind: "comment", body: longBody });
  expect((await api.resolve(ref, long.id, true)).body).toBe(longBody);
  expect((await api.get(ref, long.id)).body).toBe(longBody);
});

testActivity("Activity preserves discussion evidence and links the handed-off thread", async (fixture) => {
  const { app, project, enabled, ref, root } = fixture;
  await seedTickets(fixture);
  const api = createResourceActivityApi(app.deps, { projectId: project.id });
  const owner = createResourceActivityApi(app.deps, { projectId: project.id, extensionId: ref.extensionId });
  const file = await api.attach(ref, {
    name: "test.log",
    mimeType: "text/plain",
    data: new TextEncoder().encode("passed"),
  });
  const comment = await api.publish(ref, {
    key: "comment",
    kind: "comment",
    body: "Please review",
    attachmentIds: [file.id],
    target: { harnessId: "missing.harness", modelId: "model" },
  });
  expect(new TextDecoder().decode((await api.readAttachment(ref, file.id)).data)).toBe("passed");
  await expectRejection(api.readAttachment({ ...ref, type: "note" }, file.id)).toThrow("not found");
  await expectRejection(api.handoff(ref, comment.id)).toThrow("harness");
  expect((await api.get(ref, comment.id)).body).toBe("Please review");
  expect((await api.get(ref, comment.id)).handoffError).toContain("harness");
  await owner.publish(ref, {
    key: "change",
    kind: "change",
    body: "Status changed",
    changes: [{ field: "status", before: "ready", after: "in-progress" }],
  });
  const userChange = await createResourceActivityApi(app.deps, {
    projectId: project.id,
    extensionId: ref.extensionId,
    userInitiated: true,
  }).publish(ref, { key: "user-change", kind: "change", body: "changed status" });
  expect(userChange.author.type).toBe("user");
  expect(userChange.author.id).not.toBe(ref.extensionId);
  const fileOnly = await api.publish(ref, { key: "file-only", kind: "comment", body: "", attachmentIds: [file.id] });
  expect((await api.get(ref, fileOnly.id)).attachments.map((item) => item.name)).toEqual([file.name]);
  const workspace = await app.deps.workspaceService.createStandalone({
    project_id: project.id,
    name: "Work",
    root_path: root,
  });
  const createSession = (title: string) =>
    app.deps.sessionService.create({ project_id: project.id, title, agent: "test", status: "completed" });
  const session = await createSession("Implementer");
  const reviewer = await createSession("Reviewer");
  await app.deps.workspaceSessionService.link(workspace.id, session.id);
  await app.deps.workspaceSessionService.link(workspace.id, reviewer.id);
  const revision = { workspaceId: workspace.id, sessionId: session.id, headSha: "a".repeat(40), revision: 1 };
  const implementation = await api.publish(ref, {
    key: "implementation",
    kind: "implementation",
    body: "Done",
    revision,
    validation: [{ command: "bun test", result: "passed" }],
  });
  await expectRejection(
    api.publish(ref, {
      key: "self-review",
      kind: "review",
      body: "Passed",
      revision,
      implementationId: implementation.id,
      verdict: "passed",
    }),
  ).toThrow("independent");
  const review = await api.publish(ref, {
    key: "review",
    kind: "review",
    body: "Passed",
    revision: { ...revision, sessionId: reviewer.id },
    implementationId: implementation.id,
    verdict: "passed",
  });
  expect(review.author.id).toBe(reviewer.id);
  await expectRejection(
    api.publish(ref, {
      key: "stale-review",
      kind: "review",
      body: "Passed",
      revision: { ...revision, headSha: "b".repeat(40), sessionId: reviewer.id },
      implementationId: implementation.id,
      verdict: "passed",
    }),
  ).toThrow("exact");
  const mentioned = { ...ref, id: "referenced" };
  const mention = `[#T-2](${defaultPageResourceCodec.toUri(mentioned)})`;
  const sample = { ...ref, id: "sample" };
  const code = ["``[#T-3](", defaultPageResourceCodec.toUri(sample), ")``"].join("");
  const handoff = await api.publish(ref, {
    key: "handoff",
    kind: "comment",
    body: `Continue this work ${mention} ${mention} ${code}\n\n    [#T-3](${defaultPageResourceCodec.toUri(sample)})`,
    target: { harnessId: "example.activity-test.harness.agent", modelId: "model" },
  });
  expect((await app.deps.sessionService.query(project.id, { anchor: ref })).rows).toHaveLength(0);
  const { early, unknown, missing } = await publishEarlyReplies(ref, api, handoff.id, fileOnly.id, sample);
  for (let i = 0; i < 100; i++)
    await api.publish(ref, { key: `later-${i}`, kind: "comment", body: "Another discussion" });
  const observer = observeHandoff(app, ref, api, handoff.id, early.id);
  const launches = await Promise.all([
    api.handoff(ref, handoff.id, { workspaceId: workspace.id }),
    api.handoff(ref, handoff.id, { workspaceId: workspace.id }),
  ]).finally(observer.dispose);
  expect(launches[0]!.sessionId).toBeString();
  expect(observer.session()).toBe(launches[0]!.sessionId);
  expect(launches[0]!.handoffError).toContain("could not be linked");
  expect((await app.deps.sessionService.get(launches[0]!.sessionId!))?.title).toBe(
    "Continue this work #T-2 #T-2 ``#T-3``\n\n    #T-3",
  );
  expect((await app.deps.sessionService.query(project.id, { anchor: mentioned })).rows.map((row) => row.id)).toEqual([
    launches[0]!.sessionId!,
  ]);
  expect((await app.deps.sessionService.query(project.id, { anchor: early })).rows.map((row) => row.id)).toEqual([
    launches[0]!.sessionId!,
  ]);
  for (const anchor of [unknown, missing]) {
    expect((await app.deps.sessionService.query(project.id, { anchor })).rows).toHaveLength(0);
  }
  const reply = (replyToId: string) =>
    api.publish(ref, { key: `reply-${replyToId}`, kind: "comment", body: mention, replyToId });
  expect((await reply(handoff.id)).sessionId).toBe(launches[0]!.sessionId);
  expect((await reply(fileOnly.id)).sessionId).toBeUndefined();
  const agent = createResourceActivityApi(app.deps, { projectId: project.id, sessionId: session.id });
  const request = { key: "agent-reply", kind: "comment" as const, replyToId: handoff.id, body: mention };
  const agentReply = await agent.publish(ref, request);
  expect(agentReply.sessionId).toBe(launches[0]!.sessionId);
  expect((await app.deps.sessionService.query(project.id, { anchor: sample })).rows).toHaveLength(0);
  const discussion = await agent.publish(ref, { key: "discussion", kind: "comment", body: "Check this" });
  expect((await reply(discussion.id)).sessionId).toBe(session.id);
  expect(launches[1]!.sessionId).toBe(launches[0]!.sessionId);
  await activityStore(app, project.id).update(ref, handoff.id, (entry) => ({
    ...entry,
    sessionId: undefined,
  }));
  expect((await api.handoff(ref, handoff.id, { workspaceId: workspace.id })).sessionId).toBe(launches[0]!.sessionId);
  expect((await app.deps.sessionService.query(project.id, { anchor: ref })).rows).toHaveLength(1);
  const response = await app.app.request(`/v1/projects/${project.id}/activity/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ resource: ref }),
  });
  expect(response.status).toBe(200);
  const page = await response.json();
  expect(page.items).toHaveLength(50);
  expect(page.nextCursor).toBeString();
  const ready = Promise.withResolvers<void>();
  const updated = Promise.withResolvers<void>();
  let close = () => {};
  let changes = 0;
  const observing = streamResourceActivity(
    app.deps,
    { project_id: project.id, resource: ref },
    {
      aborted: false,
      sleep: async () => {},
      onAbort: (callback) => {
        close = callback;
      },
      write: async (event) => {
        if (event === "activity_ready") ready.resolve();
        if (event === "activity_changed") {
          changes++;
          updated.resolve();
        }
      },
    },
  );
  await ready.promise;
  await owner.publish(
    { ...ref, id: "another" },
    { key: "other-resource", kind: "change", body: "Other resource changed" },
  );
  await Bun.sleep(10);
  expect(changes).toBe(0);
  await owner.publish(ref, { key: "observed-change", kind: "change", body: "This resource changed" });
  await updated.promise;
  close();
  await observing;
  expect(changes).toBe(1);
  const source = createResourceActivityApi(app.deps, { projectId: project.id, extensionId: "pstdio.pstdio-reports" });
  const imported = await owner.importEntry(ref, {
    entry: { key: "legacy", kind: "implementation", body: "Old evidence", revision, attachmentIds: [file.id] },
    author: { type: "agent", id: "historical", name: "Historical agent" },
    createdAt: "2026-10-01T12:00:00.000Z",
    source: { projectId: project.id, extensionId: "pstdio.pstdio-reports", type: "report", id: "report" },
  });
  const disabled = await app.app.request(`/v1/projects/${project.id}/extensions/${enabled.instance.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  });
  expect(disabled.status).toBe(200);
  await expectRejection(api.get(ref, imported.id)).toThrow();
  expect((await source.get(ref, imported.id)).body).toBe("Old evidence");
  expect(new TextDecoder().decode((await source.readAttachment(ref, file.id)).data)).toBe("passed");
  await expectRejection(
    createResourceActivityApi(app.deps, { projectId: project.id, extensionId: "unrelated.owner" }).readAttachment(
      ref,
      file.id,
    ),
  ).toThrow();
});
