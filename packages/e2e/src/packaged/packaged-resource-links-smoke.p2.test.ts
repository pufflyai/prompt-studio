import { expect, test } from "bun:test";
import { type ChildProcess, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";

setupPackagedSmokeTests();

test("independent extension resources share durable links and resource Activity through the packaged SDK, HTTP and CLI", async () => {
  const root = mkdtempSync(join(tmpdir(), "packaged-resource-links-"));
  let child: ChildProcess | undefined;
  try {
    let runtime = await startPackagedServe(root);
    child = runtime.child;
    const request = async (path: string, body: unknown) => {
      const response = await fetch(`${runtime.baseUrl}${path}`, {
        method: "POST",
        headers: { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      expect(response.status, JSON.stringify(result)).toBeLessThan(300);
      return result;
    };
    const project = await request("/v1/projects", folderProjectInput({ name: "Resource links" }, root));
    for (const name of ["notes", "art"]) {
      const sourcePath = join(root, name);
      mkdirSync(sourcePath);
      writeFileSync(
        join(sourcePath, "package.json"),
        JSON.stringify({
          name,
          publisher: "test",
          version: "1.0.0",
          type: "module",
          main: "./extension.ts",
          engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
        }),
      );
      writeFileSync(
        join(sourcePath, "extension.ts"),
        `export default {
          storage: { kinds: { item: { refs: "links" } } },
          resourceKinds: [{activity:{comments:true},id:"item", ref:{kind:"resource-kind",id:"item"}, resolveMany:{kind:"command",id:"resolve-many"}, relatedOpenings:{kind:"command",id:"related"}, paths:[{prefix:"items/",resolve:{kind:"command",id:"resolve-path"}}]}],
          commandPaletteResources: [{id:"items", ref:{kind:"command-palette-resource",id:"items"}, title:"Items", resourceKind:{kind:"resource-kind",id:"item"}, refreshEvents:["view.resource-anchors.changed"], query:async () => ({items:[]})}],
          commands: [
            {id:"register",ref:{kind:"command",id:"register"},title:"Register reference",async run(ctx){
              const { records } = ctx.storage;
              await records.commit({
                operationId: records.ids.create(),
                edits: [{ kind:"item", id: "${name === "notes" ? "one" : "two"}", replace:{} }],
              });
            }},
            {id:"link-host",ref:{kind:"command",id:"link-host"},title:"Link host source",async run(ctx,params){
              const targets=[{type:"project",id:ctx.projectId}];
              if(params.legacy) await ctx.workspaces.addAnchors(params.id,targets);
              else await ctx.resources.addAnchors({type:"workspace",id:params.id},targets);
              return ctx.workspaces.get(params.id);
            }},
            {id:"related",ref:{kind:"command",id:"related"},title:"Select related resources",run(ctx){return [{resource:{type:"item",id:"two",extensionId:"test.art",projectId:ctx.project.id},autoOpen:true,region:"side",open:"preview"}];}},
            {id:"resolve-path", ref:{kind:"command",id:"resolve-path"}, title:"Resolve path", async run(_ctx, params) { return {resource:{type:"item",id:params.path,label:params.workspaceId},target:{kind:"page",page:{kind:"page",id:"items"}}}; }},
            {id:"resolve-many", ref:{kind:"command",id:"resolve-many"}, title:"Resolve resources", async run(_ctx, params) { return params.resources.map(resource => ({resource:{...resource,label:resource.id}})); }},
            {id:"link", ref:{kind:"command",id:"link"}, title:"Link", async run(ctx) { await ctx.resources.addAnchors({type:"item",id:"one"}, [{type:"item",id:"two",extensionId:"test.art",role:"result",metadata:{revision:2}}]); }},
            {id:"read", ref:{kind:"command",id:"read"}, title:"Read", async run(ctx) { return ctx.resources.listAnchors({resource:{type:"item",id:"two"},direction:"incoming"}); }},
            {id:"removed", ref:{kind:"command",id:"removed"}, title:"Removed", async run(ctx) { await ctx.resources.removed({type:"item",id:"two"}); }}
          ]
        };`,
      );
      await request(`/v1/projects/${project.id}/extensions/installed/${name}/enable`, {
        displayName: name,
        extensionId: `test.${name}`,
        name,
        manifest: { name },
        sourceKind: "local_path",
        sourcePath,
        sourceHash: null,
        sourceRef: null,
        version: null,
      });
    }
    const execute = (owner: string, command: string) =>
      request(`/v1/projects/${project.id}/extensions/commands/test.${owner}.command.${command}/execute`, {
        source: "api",
      });
    for (const owner of ["notes", "art"])
      expect(await execute(owner, "register")).toMatchObject({ outcome: { ok: true } });
    const {
      items: [workspace],
    } = await fetch(`${runtime.baseUrl}/v1/projects/${project.id}/workspaces`, {
      headers: runtimeAuthorization(runtime.descriptor),
    }).then((response) => response.json());
    const linkHost = (id: string, legacy = false) =>
      request(`/v1/projects/${project.id}/extensions/commands/test.notes.command.link-host/execute`, {
        source: "api",
        params: { id, legacy },
      });
    const linked = await linkHost(workspace.id);
    expect(linked.outcome.ok).toBe(true);
    expect(linked.outcome.value.updatedAt).not.toBe(workspace.updated_at);
    const repeated = await linkHost(workspace.id, true);
    expect(repeated.outcome.value.updatedAt).toBe(linked.outcome.value.updatedAt);
    expect((await linkHost("missing")).outcome.ok).toBe(false);
    const batch = await request(
      `/v1/projects/${project.id}/extensions/commands/test.art.command.resolve-many/execute`,
      {
        params: { resources: [{ type: "item", id: "two", extensionId: "test.art", projectId: project.id }] },
        source: "api",
      },
    );
    expect(batch).toMatchObject({ outcome: { ok: true, value: [{ resource: { id: "two", label: "two" } }] } });
    const metadata = await fetch(`${runtime.baseUrl}/v1/projects/${project.id}/extensions/ui`, {
      headers: runtimeAuthorization(runtime.descriptor),
    }).then((response) => response.json());
    expect(
      metadata.resourceKinds.find((kind: { extensionId: string }) => kind.extensionId === "test.art"),
    ).toMatchObject({
      resolveManyCommand: "test.art.command.resolve-many",
      relatedOpeningsCommand: "test.art.command.related",
      paths: [{ prefix: "items/", resolveCommand: "test.art.command.resolve-path" }],
    });
    expect(
      await request(`/v1/projects/${project.id}/extensions/commands/test.art.command.resolve-path/execute`, {
        params: { path: "items/two.md", workspaceId: "workspace" },
        source: "api",
      }),
    ).toMatchObject({
      outcome: {
        ok: true,
        value: { resource: { id: "items/two.md", label: "workspace" }, target: { kind: "page" } },
      },
    });
    expect(
      metadata.commandPaletteResources.find((provider: { extensionId: string }) => provider.extensionId === "test.art"),
    ).toMatchObject({ refreshEventIds: ["view.resource-anchors.changed"] });
    expect(await execute("notes", "link")).toMatchObject({ outcome: { ok: true } });
    expect(await execute("art", "read")).toMatchObject({
      outcome: {
        value: {
          items: [
            expect.objectContaining({
              source: expect.objectContaining({ extensionId: "test.notes" }),
              target: expect.objectContaining({ extensionId: "test.art", role: "result", metadata: { revision: 2 } }),
            }),
          ],
        },
      },
    });
    const from = JSON.stringify({ type: "item", id: "one", extensionId: "test.notes" });
    const to = JSON.stringify({ type: "item", id: "two", extensionId: "test.art" });
    const cli = (...args: string[]) => {
      const result = spawnSync(PACKAGED_BINARY_PATH, ["resources", ...args, "--project-id", project.id], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, PSTDIO_HOME: runtime.home, PSTDIO_API_URL: runtime.baseUrl },
      });
      expect(result.status, result.stderr).toBe(0);
      return JSON.parse(result.stdout);
    };
    expect(cli("links", "--resource", to, "--direction", "incoming").items).toHaveLength(1);
    const activityResource = { projectId: project.id, extensionId: "test.art", type: "item", id: "two" };
    const published = await request(`/v1/projects/${project.id}/activity/publish`, {
      resource: activityResource,
      entry: { key: "comment", kind: "comment", body: "Preserved discussion" },
    });
    expect(cli("activity", "list", "--resource", JSON.stringify(activityResource)).items).toMatchObject([
      { id: published.id, body: "Preserved discussion" },
    ]);

    await stopProcess(child);
    child = undefined;
    runtime = await startPackagedServe(root);
    child = runtime.child;
    expect(cli("links", "--resource", from).items).toHaveLength(1);
    expect(cli("activity", "read", "--resource", JSON.stringify(activityResource), "--id", published.id).body).toBe(
      "Preserved discussion",
    );
    cli("unlink", "--from", from, "--to", to);
    expect(cli("links", "--resource", to, "--direction", "both").items).toEqual([]);
    cli("link", "--from", from, "--to", to, "--role", "source");
    expect(cli("links", "--resource", from).items[0].target.role).toBe("source");
    expect(await execute("art", "removed")).toMatchObject({ outcome: { ok: true } });
    expect(cli("links", "--resource", from).items).toEqual([]);
  } finally {
    if (child) await stopProcess(child);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
