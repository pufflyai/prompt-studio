import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { createApiCredentialPlugin, createApiProxy } from "./vite-api-credential.ts";
import { createIconSprites } from "./vite-icon-sprites.ts";
import { createDashboardRuntimeConfigPlugin, resolveTerminalWebSocketUrl } from "./vite-runtime-config.ts";
import { createWorkbenchChunks } from "./vite-workbench-chunks.ts";
import { createWorkbenchPreload } from "./vite-workbench-preload.ts";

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

// https://vite.dev/config/
export default defineConfig({
  build: {
    rolldownOptions: {
      preserveEntrySignatures: "allow-extension",
      output: {
        codeSplitting: {
          groups: [
            // Keep parallel module preloads below the preview relay's stream limit.
            ...(process.env.WORKSPACE_PREVIEW_ORIGIN ? [{ name: "preview-shared", minShareCount: 2 }] : []),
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
    ...(process.env.WORKSPACE_PREVIEW_ORIGIN
      ? []
      : [createIconSprites(), createWorkbenchChunks(), createWorkbenchPreload()]),
    createDashboardRuntimeConfigPlugin({ terminalWebSocketUrl }),
    ...(apiToken ? [createApiCredentialPlugin({ target: apiProxyTarget, token: apiToken })] : []),
    react({
      // Workspace outputs and the prebuilt Monaco bundle do not need another React compilation.
      exclude: ["**/node_modules/**", "**/dist/**", "**/dist-monaco/**"],
      babel: {
        plugins: [["babel-plugin-react-compiler"]],
      },
    }),
  ],
});
