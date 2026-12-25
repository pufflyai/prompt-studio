import { existsSync } from "node:fs";
import { connect } from "node:net";
import { invocationSocket } from "pst-paths";

// Start alongside command discovery. Only the command execution receives the single-use proof.
export function cliProof(pid: number) {
  if (process.platform === "win32" || process.env.PSTDIO_INVOCATION_TOKEN) return;
  const path = invocationSocket(pid);
  if (!existsSync(path)) return;
  return new Promise<string | undefined>((resolve) => {
    const socket = connect(path);
    let value = "";
    socket.setTimeout(2000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("data", (chunk) => {
      value += chunk;
      if (value.length > 43) socket.destroy();
    });
    socket.on("end", () => resolve(/^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined));
    socket.on("close", () => resolve(undefined));
  });
}
