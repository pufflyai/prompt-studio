import { join } from "node:path";
import { resolvePstHome } from "./install-extension-source";

export const defaultWebviewCacheRoot = (env: NodeJS.ProcessEnv) =>
  join(resolvePstHome({ env }), "cache", "extension-webviews");
