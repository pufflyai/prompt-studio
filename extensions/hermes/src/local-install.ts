import { createHash } from "node:crypto";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import type { ExtensionProcessApi } from "@pstdio/sdk/extensions";

const release = "2e0157dd930767521e3f9ed1a7f61a7b59a0576d"; // Hermes Agent v1.0.0
const installers = {
  "install.sh": "834210f073bf44b46d7831cb909287a5582de9dcad322c76e8fd7a70339faa39",
  "install.ps1": "22b86db2382109b13bfd2de63e5c7c36c8e87a94dde6444f623ebd6570556ecc",
};
export const setupMessage = "Run Set up Hermes from the Prompt Studio command palette.";

export interface HermesInstallation {
  executable: string;
  version: string;
}

export const findHermes = async (
  processApi: Pick<ExtensionProcessApi, "run">,
  os = platform(),
  home = homedir(),
): Promise<HermesInstallation | undefined> => {
  const fallbacks =
    os === "win32"
      ? [
          join(
            process.env.HERMES_HOME ?? join(process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "hermes"),
            "bin",
            "hermes.exe",
          ),
        ]
      : [join(home, ".local", "bin", "hermes"), join(home, ".hermes", "hermes-agent", ".hermes", "bin", "hermes")];
  for (const executable of ["hermes", ...fallbacks]) {
    const result = await processApi.run({ command: [executable, "--version"], timeoutMs: 5000 }).catch(() => undefined);
    const version = result?.stdout.match(/\bHermes Agent\s+v?(\d+\.\d+\.\d+(?:[.-][\w.-]+)?)/i)?.[1];
    if (result?.exitCode === 0 && version) return { executable, version };
  }
};

export const supportsLocalSessions = async (processApi: Pick<ExtensionProcessApi, "run">, executable: string) => {
  const result = await processApi.run({ command: [executable, "acp", "--check"], timeoutMs: 15000 });
  return result.exitCode === 0 && result.stdout.includes("Hermes ACP check OK");
};

export const readModel = async (processApi: Pick<ExtensionProcessApi, "run">, executable: string) => {
  const result = await processApi.run({ command: [executable, "status"], timeoutMs: 30000 }).catch(() => undefined);
  if (result?.exitCode !== 0) return undefined;
  const status = result.stdout.replaceAll(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "");
  const providers = status.match(/^\s*Providers:[ \t]+([^\r\n]+)/m)?.[1]?.trim();
  const model = status.match(/^\s*Model:[ \t]+([^\r\n]+)/m)?.[1]?.trim();
  return providers && providers !== "none connected" && providers !== "unknown" && model !== "(not set)"
    ? model
    : undefined;
};

export const supportsLocalInstall = (os = platform()) => os === "darwin" || os === "linux" || os === "win32";

async function downloadInstaller(
  processApi: Pick<ExtensionProcessApi, "spawn">,
  signal: AbortSignal,
  command: string[],
) {
  signal.throwIfAborted();
  const source = processApi.spawn({ command });
  const chunks: Uint8Array[] = [];
  const diagnostics = new TextDecoder();
  let downloadError = "";
  const cancelDownload = () => void source.kill().catch(() => {});
  signal.addEventListener("abort", cancelDownload, { once: true });
  try {
    signal.throwIfAborted();
    await source.started;
    for await (const event of source.events()) {
      if (event.type === "stdout") chunks.push(event.data);
      if (event.type === "stderr") downloadError = (downloadError + diagnostics.decode(event.data)).slice(-300);
    }
    signal.throwIfAborted();
    const exit = await source.exited;
    if (exit.code !== 0)
      throw new Error(
        `Could not download the official Hermes installer (${exit.code ?? exit.signal ?? "unknown exit"}). ${downloadError.trim()}`,
      );
  } finally {
    signal.removeEventListener("abort", cancelDownload);
    await source.kill().catch(() => {});
  }
  return Buffer.concat(chunks);
}

export async function downloadVerifiedInstaller(
  processApi: Pick<ExtensionProcessApi, "spawn">,
  signal: AbortSignal,
  filename: keyof typeof installers,
  expectedHash = installers[filename],
  os = platform(),
) {
  const curl = [
    os === "win32" ? "curl.exe" : "curl",
    "--fail",
    "--silent",
    "--show-error",
    "--location",
    "--max-time",
    "25",
  ];
  const rawUrl = `https://raw.githubusercontent.com/NousResearch/hermes-agent/${release}/scripts/${filename}`;
  const sources = [
    [...curl, rawUrl],
    [
      ...curl,
      "--header",
      "Accept: application/vnd.github.raw+json",
      `https://api.github.com/repos/NousResearch/hermes-agent/contents/scripts/${filename}?ref=${release}`,
    ],
    [...curl, "--retry", "1", "--retry-max-time", "25", rawUrl],
  ];
  let failure: unknown;
  for (const command of sources) {
    try {
      const bytes = await downloadInstaller(processApi, signal, command);
      if (createHash("sha256").update(bytes).digest("hex") !== expectedHash)
        throw new Error("The downloaded Hermes installer did not match the verified release.");
      return bytes;
    } catch (error) {
      signal.throwIfAborted();
      failure = error;
    }
  }
  throw failure;
}

let installing: { owner: AbortSignal; result: Promise<HermesInstallation> } | undefined;

export async function installHermes(processApi: ExtensionProcessApi, signal: AbortSignal) {
  for (;;) {
    signal.throwIfAborted();
    const active = installing;
    if (!active) {
      const result = install(processApi, signal).finally(() => {
        installing = undefined;
      });
      installing = { owner: signal, result };
      return result;
    }

    const cancelled = Promise.withResolvers<never>();
    const onCancel = () => cancelled.reject(signal.reason);
    signal.addEventListener("abort", onCancel, { once: true });
    try {
      return await Promise.race([active.result, cancelled.promise]);
    } catch (error) {
      signal.throwIfAborted();
      // The next caller takes over if the process owner stopped its request.
      if (!active.owner.aborted) throw error;
    } finally {
      signal.removeEventListener("abort", onCancel);
    }
  }
}

async function install(processApi: ExtensionProcessApi, signal: AbortSignal) {
  const found = await findHermes(processApi);
  signal.throwIfAborted();
  if (found) return found;
  const os = platform();
  if (!supportsLocalInstall(os)) throw new Error("Local Hermes setup is available on macOS, Linux, and Windows.");
  const filename = os === "win32" ? "install.ps1" : "install.sh";
  const bytes = await downloadVerifiedInstaller(processApi, signal, filename);

  const command =
    os === "win32"
      ? [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `[Console]::InputEncoding = [System.Text.Encoding]::UTF8; & ([scriptblock]::Create([Console]::In.ReadToEnd())) -Commit '${release}' -NonInteractive -NoGatewayService -SkipBrowser -SkipComputerUse`,
        ]
      : [
          "bash",
          "-s",
          "--",
          "--commit",
          release,
          "--non-interactive",
          "--no-gateway-service",
          "--skip-browser",
          "--skip-computer-use",
        ];
  const child = processApi.spawn({ command });
  const cancelInstall = () => void child.kill().catch(() => {});
  signal.addEventListener("abort", cancelInstall, { once: true });
  const drain = (async () => {
    for await (const _event of child.events()) {
      /* drain installer progress */
    }
  })();
  try {
    signal.throwIfAborted();
    await child.started;
    await child.write(bytes);
    await child.end();
    await drain;
    signal.throwIfAborted();
    if ((await child.exited).code !== 0)
      throw new Error("Hermes installation did not finish. Check Hermes's install log, then run Set up Hermes again.");
  } finally {
    signal.removeEventListener("abort", cancelInstall);
    await child.kill().catch(() => {});
    await drain.catch(() => {});
  }
  const installation = await findHermes(processApi);
  if (!installation)
    throw new Error(
      "Hermes was installed but Prompt Studio could not find its launcher. Restart Prompt Studio and try again.",
    );
  return installation;
}
