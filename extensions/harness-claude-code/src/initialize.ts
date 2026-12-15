import { spawn } from "node:child_process";
import { resolveClaudeCommand } from "./cli";

const asRecord = (value: unknown) =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;

export const initializeClaude = (cwd?: string) =>
  new Promise<Record<string, unknown>>((resolve, reject) => {
    const command = resolveClaudeCommand();
    const child = spawn(
      command,
      [
        "--output-format",
        "stream-json",
        "--verbose",
        "--input-format",
        "stream-json",
        "--print",
        "--no-session-persistence",
      ],
      {
        cwd,
        env: { ...process.env, CLAUDECODE: "" },
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
        shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(command),
      },
    );
    let buffer = "";
    let settled = false;
    const timer = setTimeout(() => finish(new Error("Claude initialization timed out.")), 10_000);

    const finish = (error?: Error, payload?: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(payload ?? {});
    };

    child.on("error", (error) => finish(error));
    child.stdin.on("error", (error) => finish(error));
    child.stdout.setEncoding("utf8");
    child.on("close", (code) => {
      if (!settled) finish(new Error(`Claude exited before initialization (${code ?? "unknown"}).`));
    });
    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        try {
          const message = asRecord(JSON.parse(line));
          const response = asRecord(message?.response);
          if (message?.type !== "control_response" || response?.request_id !== "models") continue;
          const payload = asRecord(response.response);
          if (!payload || response.subtype === "error") finish(new Error("Claude initialization failed."));
          else finish(undefined, payload);
        } catch {
          // Ignore non-protocol output from the CLI.
        }
      }
    });

    child.stdin.write(
      `${JSON.stringify({
        type: "control_request",
        request_id: "models",
        request: { subtype: "initialize" },
      })}\n`,
    );
  });
