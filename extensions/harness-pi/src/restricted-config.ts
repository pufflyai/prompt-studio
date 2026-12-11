import { readManagedPiVersion, resolveManagedPiCommand } from "./cli";

export const restrictedPiProvider = "pstdio-restricted";
export const restrictedPiConfig = () => {
  if (process.platform !== "linux" && process.platform !== "darwin") return null;
  if (process.env.PSTDIO_PI_RESTRICTED_ENABLED !== "1") return null;
  const key = process.env.PSTDIO_RESTRICTED_PROVIDER_KEY;
  const model = process.env.PSTDIO_PI_RESTRICTED_MODEL;
  const rawUrl = process.env.PSTDIO_PI_RESTRICTED_BASE_URL;
  if (!key || !model || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*\/[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(model) || !rawUrl)
    return null;
  try {
    const url = new URL(rawUrl);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      (url.protocol === "http:" && url.hostname !== "127.0.0.1") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      /[$!]/.test(rawUrl)
    )
      return null;
    const command = resolveManagedPiCommand();
    if (readManagedPiVersion(command.command, command.env) !== "0.79.0") return null;
    const baseUrl = url.href.replace(/\/$/, "");
    return {
      key,
      model,
      nativeModel: model.slice(model.indexOf("/") + 1),
      baseUrl,
      inferenceUrl: `${baseUrl}/chat/completions`,
      command: command.command,
    };
  } catch {
    return null;
  }
};
