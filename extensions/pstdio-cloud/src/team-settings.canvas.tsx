import { Stack } from "@chakra-ui/react";
import { useState } from "react";
import { CloudContext } from "./cloud-context";
import { TeamSettings } from "./team-settings";
import { createTeamSettingsFixture } from "./team-settings-fixture";

export default {
  title: "Extensions/Prompt Studio Cloud/Team settings",
  description: "Production Teams UI with a synthetic local account bridge. No host requests or real records.",
};
const Frame = ({ role, state }: { role: string; state: string }) => {
  const [client] = useState(() => createTeamSettingsFixture(role, state));
  return (
    <CloudContext
      value={{
        client,
        t: (key, fallback = key, values) =>
          fallback.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(values?.[name] ?? name)),
      }}
    >
      <Stack h="2xl" maxH="full" minH="0" gap="0">
        <TeamSettings managedExtensionsEnabled projectId="canvas-project" />
      </Stack>
    </CloudContext>
  );
};
export const TeamManagement = {
  args: { role: "owner", state: "ready" },
  controls: {
    role: { type: "select", options: ["owner", "member"].map((value) => ({ value, label: value })) },
    state: {
      type: "select",
      options: ["ready", "no-team", "loading", "error"].map((value) => ({ value, label: value })),
    },
  },
  render: ({ role, state }: { role: string; state: string }) => (
    <Frame key={`${role}-${state}`} role={role} state={state} />
  ),
};
