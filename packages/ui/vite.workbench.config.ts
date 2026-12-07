import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: resolve(import.meta.dirname, "../ui-core/examples/gallery/workbench-preview"),
  server: { host: "127.0.0.1", port: 4174, strictPort: true },
  esbuild: { jsx: "automatic" },
  optimizeDeps: { include: ["react", "react-dom/client"] },
  resolve: {
    dedupe: ["react", "react-dom", "@emotion/react", "@ui-sdk/react"],
    // The existing Canvas can run against the public package without depending on the dashboard.
    alias: [
      { find: /^@pstdio\/ui-core\/workbench$/, replacement: resolve(import.meta.dirname, "dist/workbench.js") },
      { find: /^@pstdio\/ui-core\/styles\.css$/, replacement: resolve(import.meta.dirname, "dist/workbench.css") },
    ],
  },
});
