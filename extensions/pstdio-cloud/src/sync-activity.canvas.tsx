import { HStack, Stack } from "@chakra-ui/react";
import { createWebviewClient, type ProjectSyncStatus } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { AccountSignIn as AccountSignInPreview } from "./account-sign-in-actions.examples";
import { Button } from "./button";
import { CloudContext } from "./cloud-context";
import {
  Downloading as DownloadingPreview,
  SetupFailed as SetupFailedPreview,
  Synced as SyncedPreview,
  SyncStopped as SyncStoppedPreview,
} from "./cloud-details.examples";
import type { cloudCommands } from "./project-state";
import { SyncActivity, SyncProgress } from "./sync-activity";
import { TeamManagement as TeamManagementPreview } from "./team-settings.examples";

export default {
  title: "Extensions/Prompt Studio Cloud/Account and sync",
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
      <Stack p="md" gap="md">
        <HStack flexWrap="wrap" gap="xs">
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
        </HStack>
        {active && <SyncProgress sync={sync} />}
        <SyncActivity sync={sync} />
      </Stack>
    </CloudContext>
  );
};

export const AccountSignIn = {
  name: "Account sign in",
  description: "Choose among the providers enabled on this deployment.",
  render: () => <AccountSignInPreview />,
};

export const Downloading = {
  name: "Downloading",
  description: "The status bar popover with synthetic Cloud data.",
  render: () => <DownloadingPreview />,
};

export const Synced = {
  name: "Synced",
  description: "The status bar popover with synthetic Cloud data.",
  render: () => <SyncedPreview />,
};

export const SetupFailed = {
  name: "Setup failed",
  description: "The status bar popover with synthetic Cloud data.",
  render: () => <SetupFailedPreview />,
};

export const SyncStopped = {
  name: "Sync stopped",
  description: "The status bar popover with synthetic Cloud data.",
  render: () => <SyncStoppedPreview />,
};

export const TeamManagement = {
  name: "Team settings",
  description: "Production Teams UI with a synthetic local account bridge. No host requests or real records.",
  ...TeamManagementPreview,
};
