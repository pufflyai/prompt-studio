import * as Settings from "./cloud-settings-previews";
import * as Status from "./cloud-status-previews";

export default { title: "Extensions/Prompt Studio Cloud/Overview" };

export const CloudStatusStates = {
  name: "Status bar states",
  render: Status.CloudStatusStates,
};
const states = {
  Synced: Status.CloudPopoverSynced,
  Offline: Status.CloudPopoverOffline,
  "Coming soon": Status.CloudPopoverComingSoon,
};
export const CloudPopoverSynced = {
  name: "Status bar popover",
  args: { state: "Synced" },
  controls: {
    state: { type: "select", label: "State", options: Object.keys(states).map((value) => ({ value, label: value })) },
  },
  render: ({ state }: { state: keyof typeof states }) => {
    const Preview = states[state] ?? states.Synced;
    return <Preview />;
  },
};

export const CloudSettingsConnected = {
  name: "Connected settings",
  render: Settings.CloudSettingsConnected,
};
export const CloudSettingsLocal = {
  name: "Local project settings",
  render: Settings.CloudSettingsLocal,
};
export const CloudSettingsComingSoon = {
  name: "Coming soon settings",
  render: Settings.CloudSettingsComingSoon,
};
export const CloudMakeLocalConfirmation = {
  name: "Make local confirmation",
  render: Settings.CloudMakeLocalConfirmation,
};
