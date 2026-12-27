import type { NavigationTarget, ResourceRef, TreeNode } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { needsLogin, pausedChannelIds } from "../channel-state";
import { commands } from "../commands";
import { treePresentation } from "../presentations";
import { radarItems } from "../radar-records";
import { type Channel, readSettings } from "../settings";
import { builtInChannels } from "../sites";
import { channelResource, newest, pageRef, radarChanged, settingsSection } from "../store";

export const sections = [
  { id: "research", label: "Research", icon: "Telescope" },
  { id: "voice", label: "Voice", icon: "PenLine" },
  { id: "agent", label: "Research agent", icon: "Bot" },
] as const;
type Section = (typeof sections)[number];
export type SettingsPart = { kind: "section"; id: Section["id"] } | { kind: "channel"; id: string };
export const settingsPartOf = (resource?: ResourceRef): SettingsPart => {
  if (resource?.type === channelResource.id) return { kind: "channel", id: resource.id };
  return { kind: "section", id: sections.find((section) => section.id === resource?.id)?.id ?? "research" };
};
const settingsTarget = (resource: ResourceRef, from?: ResourceRef) =>
  ({ kind: "viewer", operation: "switch", from, resource, page: pageRef("settings") }) satisfies NavigationTarget;
export const sectionRef = (section: Section = sections[0]) =>
  ({ type: settingsSection.id, id: section.id, label: section.label }) satisfies ResourceRef;
type RowIcon = Pick<TreeNode, "icon" | "iconColor" | "iconTooltip">;
const row = (
  id: string,
  label: string,
  icon: RowIcon,
  target: ReturnType<typeof settingsTarget>,
  open?: ResourceRef,
) => ({
  id,
  label,
  ...icon,
  resource: target.resource,
  target,
  selected: open?.type === target.resource.type && open.id === target.resource.id,
});
const channelIcon = (channel: Channel, paused: boolean, loginNeeded: boolean) => {
  if (paused) return { icon: "Pause" };
  if (loginNeeded)
    return {
      icon: "KeyRound",
      iconColor: "fg.warning",
      iconTooltip: `The last run could not log in to ${channel.name}. Log in to it in the research agent's browser.`,
    };
  return { icon: channel.url ? "Globe" : "RadioTower" };
};

/** Lists the sections and channels that can open inside the current Settings viewer. */
export const settingsMenu = defineComponentView({
  id: "settings-menu",
  title: "Settings sections",
  presentation: treePresentation,
  source: {
    refreshEvents: [radarChanged],
    defaultExpandedSectionIds: ["channels"],
    async body(ctx, { renderer }) {
      const { channels } = await readSettings(ctx.settings);
      const paused = await pausedChannelIds(ctx);
      const runs = newest(await radarItems(ctx, "runs"), (run) => run.startedAt);
      const current = renderer.resource;
      const open = current ?? sectionRef();
      const sectionNodes: TreeNode[] = sections.map((section) =>
        row(section.id, section.label, { icon: section.icon }, settingsTarget(sectionRef(section), current), open),
      );
      const missing = builtInChannels.filter((builtIn) => !channels.some((channel) => channel.id === builtIn.id));
      return [
        { id: "sections", collapsible: false, nodes: sectionNodes },
        {
          id: "channels",
          label: "Channels",
          actions: [
            {
              id: "add-channel",
              label: "Add channel",
              icon: "Plus",
              command: commands["add-channel"].ref,
              input: {
                name: {
                  type: "select",
                  label: "Channel",
                  description: "Pick a built-in site, or type the name of a new one.",
                  options: missing.map((channel) => ({ label: channel.name, value: channel.name })),
                  allowCustomValues: true,
                  required: true,
                },
                url: { type: "text", label: "Link", description: "Where the agent reads a new channel." },
              },
              submitLabel: "Add",
            },
          ],
          nodes: channels.map((channel) => ({
            ...row(
              channel.id,
              channel.name,
              channelIcon(channel, paused.has(channel.id), needsLogin(runs, channel.id)),
              settingsTarget({ type: channelResource.id, id: channel.id, label: channel.name }, current),
              open,
            ),
            actions: [
              {
                id: "set-channel-paused",
                label: paused.has(channel.id) ? "Resume channel" : "Pause channel",
                icon: paused.has(channel.id) ? "Play" : "Pause",
                command: commands["set-channel-paused"].ref,
                params: { id: channel.id, paused: !paused.has(channel.id) },
              },
              {
                id: "remove-channel",
                label: "Remove channel",
                icon: "Trash2",
                command: commands["remove-channel"].ref,
                params: { id: channel.id },
              },
            ],
          })),
        },
      ];
    },
  },
});
