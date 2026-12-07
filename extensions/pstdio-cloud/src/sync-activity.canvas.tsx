import { createWebviewClient, type ProjectSyncStatus } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { Button } from "./button";
import { CloudContext } from "./cloud-context";
import type { cloudCommands } from "./project-state";
import { SyncActivity, SyncProgress } from "./sync-activity";

export default {
  title: "Extensions/Prompt Studio Cloud/Sync activity",
  description: "Synthetic project data sources and file transfers.",
};

const modes = ["Waiting", "Downloading", "Uploading", "Offline", "Synced"] as const;
export const DownloadDetails = () => {
  const [mode, setMode] = useState<(typeof modes)[number]>("Waiting");
  const active = mode === "Downloading" || mode === "Uploading";
  const sync: ProjectSyncStatus = {
    state: "first-download-incomplete",
    offlineReady: false,
    sources: [
      {
        id: "sessions",
        name: "Sessions",
        phase: active ? "receiving-records" : "record-stream:merge",
        connected: mode !== "Offline",
        busy: active,
        downloaded: mode === "Synced",
        canRetry: true,
        lastProgressAt: "2026-11-12T06:32:00Z",
        download: { completed: 2, total: mode === "Synced" ? 3 : null },
        files: active
          ? [
              {
                id: "older",
                name: "older-transcript.json",
                direction: "download",
                status: "completed",
                byteLength: 1200,
                completedBytes: 1228,
                totalBytes: 1228,
              },
              {
                id: "draft",
                name: "draft-draft.json",
                direction: mode === "Uploading" ? "upload" : "download",
                status: "active",
                byteLength: 320,
                completedBytes: 32,
                totalBytes: 348,
              },
            ]
          : [],
      },
      {
        id: "core",
        name: "Project information",
        phase: "ready",
        connected: mode !== "Offline",
        busy: false,
        downloaded: true,
        files: [],
      },
    ],
  };
  const client = createWebviewClient<typeof cloudCommands>({
    extensionId: "pstdio.pstdio-cloud",
    call: async <T,>() => undefined as T,
    onEvent: () => () => {},
  });
  return (
    <CloudContext
      value={{
        client,
        t: (key, fallback = key, values) =>
          fallback.replace(/\{\{(\w+)\}\}/g, (_match, key) => String(values?.[key] ?? key)),
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          padding: "var(--pstdio-space-xl)",
          gap: "var(--pstdio-space-xl)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "var(--pstdio-space-md)" }}>
          {modes.map((value) => (
            <Button
              key={value}
              size="sm"
              variant="outline"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
            >
              {value}
            </Button>
          ))}
        </div>
        {active && <SyncProgress sync={sync} />}
        <SyncActivity sync={sync} />
      </div>
    </CloudContext>
  );
};
