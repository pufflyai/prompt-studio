import type { CommandContext } from "@pstdio/sdk/extensions";
import { checkResult, type routineSettings } from "./routine-config";

export class PrecheckFailure extends Error {
  constructor(
    public code: "precheck_timeout" | "precheck_invalid_result" | "precheck_failed" | "precheck_output_limit",
  ) {
    super(code);
  }
}

export async function evaluateCheck(
  ctx: CommandContext,
  workspaceId: string,
  settings: ReturnType<typeof routineSettings.parse>,
  checkpoint: string | null,
) {
  const child = await ctx.process.spawn({ command: settings.check.command, workspaceId, lifetime: "call" });
  let failure: PrecheckFailure | undefined;
  const stop = (code: PrecheckFailure["code"]) => {
    failure ??= new PrecheckFailure(code);
    void child.kill().catch(() => undefined);
  };
  const timer = setTimeout(() => stop("precheck_timeout"), settings.check.timeoutMs);
  const abort = () => {
    void child.kill().catch(() => undefined);
  };
  ctx.signal.addEventListener("abort", abort, { once: true });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    ctx.signal.throwIfAborted();
    await child.started;
    await child.write(`${JSON.stringify({ successfulCheckpoint: checkpoint })}\n`);
    await child.end();
    for await (const event of child.events()) {
      if (event.type === "exit") {
        if (event.exit.code !== 0 && !failure) failure = new PrecheckFailure("precheck_failed");
        continue;
      }
      bytes += event.data.byteLength;
      if (bytes > 16 * 1024) stop("precheck_output_limit");
      else if (event.type === "stdout") chunks.push(event.data);
    }
    ctx.signal.throwIfAborted();
    if (failure) throw failure;
    const data = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return checkResult.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)));
    } catch {
      throw new PrecheckFailure("precheck_invalid_result");
    }
  } finally {
    clearTimeout(timer);
    ctx.signal.removeEventListener("abort", abort);
    await child.kill();
    await child.treeExited;
  }
}
