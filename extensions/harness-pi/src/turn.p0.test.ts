import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JsonPatch, SessionMessage } from "@pstdio/sdk/extensions";
import { startPiTurn } from "./turn";

test("a long Pi turn publishes only changes, including an earlier tool result and prompt attachments", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-incremental-"));
  try {
    const script = join(root, "provider.ts");
    await Bun.write(join(root, "file.txt"), "x");
    await Bun.write(
      script,
      `
      const emit = value => console.log(JSON.stringify(value));
      const message = message => { emit({type:"message_start",message}); emit({type:"message_end",message}); };
      let pending = "";
      for await (const chunk of Bun.stdin.stream()) {
        pending += new TextDecoder().decode(chunk);
        const lines = pending.split("\\n");
        pending = lines.pop();
        for (const line of lines) {
          const command = JSON.parse(line);
          if (command.type === "get_state")
            emit({type:"response",id:command.id,command:"get_state",success:true,data:{sessionId:"native",isStreaming:false,isCompacting:false}});
          if (command.type !== "prompt") continue;
          emit({type:"response",id:command.id,command:"prompt",success:true});
          emit({type:"agent_start"});
          message({role:"user",content:"Native prompt"});
          message({role:"assistant",content:[{type:"toolCall",id:"call",name:"read",arguments:{path:"file"}}]});
          for (let index=0; index<500; index++) message({role:"assistant",content:"message "+index});
          message({role:"toolResult",toolCallId:"call",content:"done"});
          emit({type:"agent_end",messages:[]});
        }
      }
    `,
    );
    const messages: SessionMessage[] = [];
    const patches: JsonPatch[] = [];
    const events = {
      getMessages: () => messages,
      push(patch: JsonPatch) {
        patches.push(patch);
        const index = Number(patch.path.split("/").at(-1));
        if (patch.op === "remove") messages.splice(index, 1);
        else if (patch.op === "add") messages.splice(index, 0, patch.value as SessionMessage);
        else messages[index] = patch.value as SessionMessage;
      },
    };
    const turn = startPiTurn(
      {
        prompt: "Read the file",
        sessionId: "host",
        cwd: root,
        events,
        attachments: [
          {
            fileId: "file",
            fileName: "file.txt",
            mimeType: "text/plain",
            localPath: join(root, "file.txt"),
            url: "/file",
            sizeBytes: 1,
          },
        ],
      },
      { command: [process.execPath, script] },
    );
    await turn.session;
    expect(await turn.done).toEqual({ status: "completed" });
    expect(messages).toHaveLength(502);
    expect(messages[0].parts).toContainEqual(expect.objectContaining({ type: "file", fileId: "file" }));
    expect(messages[1].parts[0]).toMatchObject({ type: "tool", status: "completed", state: { output: "done" } });
    expect(patches.every((patch) => patch.path !== "/messages")).toBe(true);
    expect(patches.at(-1)?.path).toBe("/messages/1");
    expect(Buffer.byteLength(JSON.stringify(patches))).toBeLessThan(500000);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Pi refuses to prompt a different session matched by prefix", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-mismatch-"));
  try {
    const script = join(root, "provider.ts");
    await Bun.write(
      script,
      `
      for await (const chunk of Bun.stdin.stream()) {
        const command=JSON.parse(new TextDecoder().decode(chunk));
        if(command.type==="prompt") await Bun.write("prompted","yes");
        console.log(JSON.stringify({type:"response",id:command.id,success:true,data:{sessionId:"other-id"}}));
      }
    `,
    );
    const turn = startPiTurn(
      {
        agentSessionId: "other",
        sessionId: "host",
        cwd: root,
        prompt: "Private",
        events: { getMessages: () => [], push: () => {} },
      },
      { command: [process.execPath, script] },
    );
    try {
      await expect(turn.session).rejects.toThrow("full Pi session ID");
    } finally {
      await turn.stop();
    }
    expect(await Bun.file(join(root, "prompted")).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
