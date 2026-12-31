import { Box } from "@chakra-ui/react";
import {
  type AccountStatus,
  createWebviewClient,
  type ProjectSyncSource,
  type ProjectSyncStatus,
} from "@pstdio/sdk/extensions";
import { CloudContext } from "./cloud-context";
import { CloudDetailsView } from "./cloud-details";
import type { CloudProjectState, cloudCommands } from "./project-state";

export default {
  title: "Extensions/Prompt Studio Cloud/Details popover",
  description: "The status bar popover with synthetic Cloud data.",
};

const account: AccountStatus = {
  login: { email: "person@example.com" } as AccountStatus["login"],
  features: { relay: true },
  cloudProjects: ["synthetic"],
  cloudProjectsLoaded: true,
};
const devices = [
  {
    id: "this",
    name: "MacBook Pro",
    platform: "darwin",
    createdAt: "2026-11-01T00:00:00Z",
    lastSeenAt: "2026-11-30T00:00:00Z",
    online: true,
    current: true,
  },
  {
    id: "other",
    name: "Studio",
    platform: "darwin",
    createdAt: "2026-11-01T00:00:00Z",
    lastSeenAt: "2026-11-30T00:00:00Z",
    online: true,
    current: false,
  },
];
const ready = (id: string, name: string): ProjectSyncSource => ({
  id,
  name,
  phase: "ready",
  connected: true,
  busy: false,
  downloaded: true,
  files: [],
});
const sessions = (active: boolean): ProjectSyncSource => ({
  id: "personal",
  name: "Sessions and history",
  phase: active ? "receiving-history" : "ready",
  connected: true,
  busy: active,
  downloaded: !active,
  download: active ? { completed: 12, total: 40 } : undefined,
  files: [
    {
      id: "a",
      name: "planning-notes.md",
      direction: "upload",
      status: "completed",
      byteLength: 2048,
      completedBytes: 2076,
      totalBytes: 2076,
    },
    {
      id: "b",
      name: "screenshot-2026-11-30.png",
      direction: "download",
      status: active ? "active" : "completed",
      byteLength: 480_000,
      completedBytes: active ? 192_000 : 480_028,
      totalBytes: 480_028,
    },
    {
      id: "c",
      name: "a-very-long-conversation-transcript-name-that-does-not-fit-on-one-row.json",
      direction: "upload",
      status: active ? "queued" : "completed",
      byteLength: 9000,
      completedBytes: active ? 0 : 9028,
      totalBytes: 9028,
    },
  ],
});
const sources = (active: boolean) => [
  ready("core", "Project information"),
  ready("publications", "Extensions"),
  ready("automations", "Automations"),
  ready("activity", "Resource Activity"),
  ready("seen", "Seen resource changes"),
  sessions(active),
  ready("pstdio-planner", "Planner"),
  ready("pstdio-notes", "Notes"),
];

const Popover = (props: { sync: ProjectSyncStatus; project?: CloudProjectState }) => {
  const { sync, project = { state: "ready" } } = props;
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
      {/* The status bar popover bounds its webview; this frame stands in for that bound. */}
      <Box w="performance-popover" h="md" display="flex" flexDirection="column" borderWidth="1px">
        <CloudDetailsView
          projectId="synthetic"
          data={{
            account,
            owningTeamId: undefined,
            owningTeamName: undefined,
            projectRelay: true,
            canManageProject: true,
            canReadTeamProjectAccess: false,
            sync,
            devices,
            project,
            signingIn: false,
          }}
          online
          error={undefined}
          refresh={async () => {}}
          openSettings={async () => {}}
        />
      </Box>
    </CloudContext>
  );
};

export const Downloading = () => (
  <Popover
    sync={{
      state: "first-download-incomplete",
      offlineReady: false,
      download: { completed: 52, total: 80 },
      sources: sources(true),
    }}
  />
);

export const Synced = () => <Popover sync={{ state: "synced", offlineReady: true, sources: sources(false) }} />;

export const SetupFailed = () => (
  <Popover
    sync={{ state: "synced", offlineReady: true, sources: sources(false) }}
    project={{ state: "failed", error: "The project folder could not be created." }}
  />
);

export const SyncStopped = () => (
  <Popover
    sync={{
      state: "needs-attention",
      offlineReady: false,
      download: { completed: 52, total: 80 },
      sources: sources(true),
    }}
  />
);
