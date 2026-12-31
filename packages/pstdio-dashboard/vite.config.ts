import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { createApiCredentialPlugin, createApiProxy } from "./vite-api-credential.ts";
import { createDashboardRuntimeConfigPlugin, resolveTerminalWebSocketUrl } from "./vite-runtime-config.ts";

const apiProxyTarget = process.env.PSTDIO_API_URL ?? "http://localhost:19841";
// An API with a token is reached only through this server, terminal included (vite-api-credential.ts).
const apiToken = process.env.PSTDIO_API_TOKEN;
const terminalWebSocketUrl = apiToken
  ? undefined
  : resolveTerminalWebSocketUrl({
      apiProxyTarget,
      terminalWebSocketUrl: process.env.PSTDIO_TERMINAL_WEBSOCKET_URL,
    });
const apiProxy = apiToken
  ? createApiProxy(apiProxyTarget, apiToken)
  : {
      "/v1": { target: apiProxyTarget, ws: true },
      "/healthz": apiProxyTarget,
    };

const changelog = readFileSync(path.resolve(import.meta.dirname, "../pstdio/CHANGELOG.md"), "utf8");
const [version, ...lines] = changelog.split(/^## +/m, 2)[1].split(/\r?\n/);
const notes = lines
  .filter((line) => line.startsWith("- ") && !line.startsWith("- Updated dependencies"))
  .map((line) => line.replace(/^- (?:[a-f0-9]{7,40}: )?/, "").replaceAll("`", ""))
  .slice(0, 3);

// https://vite.dev/config/
export default defineConfig({
  define: { __PSTDIO_RELEASE__: JSON.stringify({ version, notes }) },
  build: {
    // Keep visual guides inside the lazy release module for sandboxed Home webviews.
    assetsInlineLimit: (file) => (path.basename(file).startsWith("prompt-studio-0-46-") ? true : undefined),
    rolldownOptions: {
      preserveEntrySignatures: "allow-extension",
      output: {
        codeSplitting: {
          groups: [
            {
              // Preserve the UI library's lazy component boundary when bundling the app.
              name: "markdown-editor",
              test: /[\\/]ui[\\/]dist[\\/]markdown-editor-[^/\\]+\.js$/,
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
  // Preview test artifacts contain HTML too; only the app is a development entry.
  optimizeDeps: { entries: ["index.html"] },
  server: {
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@chakra-ui/react",
      "@emotion/react",
      "@emotion/styled",
    ],
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      $fonts: path.resolve(import.meta.dirname, "public/font"),
    },
  },
  plugins: [
    createDashboardRuntimeConfigPlugin({ terminalWebSocketUrl }),
    ...(apiToken ? [createApiCredentialPlugin({ target: apiProxyTarget, token: apiToken })] : []),
    react({
      // Workspace dist entries have already passed through the React compiler.
      exclude: ["**/node_modules/**", "**/dist/**"],
      babel: {
        plugins: [["babel-plugin-react-compiler"]],
      },
    }),
  ],
});
