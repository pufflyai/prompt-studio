export const webviewBuildOptionsFor = (previewOrigin?: string) =>
  ({
    target: "browser",
    format: "esm",
    // Preview frames receive a data URL with no base for relative chunk imports (ADR 0178).
    splitting: !previewOrigin,
    define: { "process.env.NODE_ENV": '"production"' },
    minify: true,
    naming: {
      entry: "module.[ext]",
      chunk: "chunk-[hash].[ext]",
      asset: previewOrigin ? "preview-[hash].[ext]" : "[name]-[hash].[ext]",
    },
    outputFormat: 1,
  }) satisfies Partial<Bun.BuildConfig> & { outputFormat: number };

export const extensionWebviewBuildOptions = webviewBuildOptionsFor(process.env.WORKSPACE_PREVIEW_ORIGIN);
