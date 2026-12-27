import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION, type InvocationAuthority } from "pst-api-contracts/extension-kernel";
import { createTestApp } from "../../../test-utils/create-test-app";
import { executeProjectExtensionCommand } from "../execute-project-extension-command";

test("a resource owner sees only host subjects, and a previous approval decision cannot authorize a later call", async () => {
  const root = mkdtempSync(join(tmpdir(), "access-"));
  const app = await createTestApp();
  try {
    const { id: projectId } = await app.deps.projectService.create({ name: "Access" });
    const sourcePath = join(root, "board");
    mkdirSync(sourcePath);
    const manifest = {
      name: "board",
      publisher: "example",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    };
    writeFileSync(join(sourcePath, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default {
 resourceKinds:[{id:"board",ref:{kind:"resource-kind",id:"board"},resolveMany:{kind:"command",id:"resolve"},authorizeAccess:{kind:"command",id:"allow"}}],
 commands:[
 {id:"resolve",title:"Resolve",readOnly:true,ref:{kind:"command",id:"resolve"},run:(_,p)=>p.resources.filter(r=>r.id==="shared").map(resource=>({resource}))},
 {id:"allow",title:"Check",readOnly:true,ref:{kind:"command",id:"allow"},run:(_,p)=>({allowed:p.operation!=="approve" || p.participant.actor.kind==="human"})},
 {id:"apply",title:"Apply",mutating:true,ref:{kind:"command",id:"apply"},async run(ctx){
   const store=ctx.storage.collection("approvals");
   const verdict=await ctx.resources.checkAccess({id:"shared",type:"board"},"approve");
   if(verdict.allowed)await store.put("approved",{by:verdict.participant.personId});
   return Boolean(await store.get("approved"));
 }},
 {id:"check",title:"Check access",ref:{kind:"command",id:"check"},run:(ctx,p)=>ctx.resources.checkAccess({id:p.id,type:"board",label:"forged"},p.operation,p.person)}
 ]}`,
    );
    const { instance } = await app.deps.extensionService.enableInstalledSourceForProject({
      projectId,
      sourcePath,
      sourceKind: "local_path",
      name: "board",
      installName: "board",
      extensionId: "example.board",
      displayName: "Board",
      manifest,
    });
    let active = true;
    app.deps.accountService.projectParticipant = () => async () => (active ? { personId: "p1", deviceId: "d1" } : null);
    const check = async (subject: InvocationAuthority["subject"], operation: string, id = "shared") => {
      const { outcome } = await executeProjectExtensionCommand(app.deps, {
        projectId,
        commandId: "example.board.command.check",
        authority: { version: 1, projectId, deviceId: "d1", subject },
        body: { source: "api", params: { id, operation, person: { kind: "human", personId: "forged" } } },
      });
      if (!outcome.ok) throw new Error(outcome.reason);
      return outcome.value;
    };
    const human = { kind: "human", principalId: "local-owner:d1" } as const;
    const agent = { kind: "session-request", sessionId: "session", requestId: "req", deviceId: "d1" } as const;
    for (const operation of ["view", "join-presence", "broadcast", "supply-agent-context", "approve"])
      expect(await check(human, operation)).toMatchObject({
        allowed: true,
        participant: { personId: "p1", deviceId: "d1", actor: { kind: "human" } },
      });
    expect(await check(agent, "view")).toMatchObject({
      allowed: true,
      participant: { actor: { kind: "agent", requestId: "req" } },
    });
    expect(await check({ kind: "automation", runId: "run", commandRef: "ref", deviceId: "d1" }, "view")).toMatchObject({
      allowed: true,
      participant: { actor: { kind: "automation", runId: "run" } },
    });
    expect(await check(agent, "approve")).toMatchObject({ allowed: false });
    expect(await check(null, "approve")).toMatchObject({ allowed: false });
    expect(await check(human, "view", "missing")).toMatchObject({ allowed: false });
    let checks = 0;
    app.deps.accountService.projectParticipant = () => async () =>
      ++checks === 1 ? { personId: "p1", deviceId: "d1" } : null;
    const apply = async () =>
      (
        await executeProjectExtensionCommand(app.deps, {
          projectId,
          commandId: "example.board.command.apply",
          authority: { version: 1, projectId, deviceId: "d1", subject: human },
          body: { source: "api", params: {} },
        })
      ).outcome;
    expect(await apply()).toMatchObject({ ok: true, value: false });
    expect(checks).toBe(2);
    app.deps.accountService.projectParticipant = () => async () => (active ? { personId: "p1", deviceId: "d1" } : null);
    expect(await apply()).toMatchObject({ ok: true, value: true });
    active = false;
    expect(await check(human, "approve")).toMatchObject({ allowed: false });

    // Disable the owner during the final membership renewal, while the caller still holds its runtime.
    let renewals = 0;
    app.deps.accountService.projectParticipant = () => async () => {
      if (++renewals === 2) await app.deps.extensionService.setProjectExtensionEnabled(instance.id, false);
      return { personId: "p1", deviceId: "d1" };
    };
    expect(await check(human, "approve")).toMatchObject({ allowed: false });
    expect(renewals).toBe(2);
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});
