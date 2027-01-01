import { Button, Icon, Text } from "@chakra-ui/react";
import { Bookmark, ChevronDown, Cpu, TerminalIcon } from "lucide-react";
import { useState } from "react";
import { SearchableMenu, type SearchableMenuItem } from "../overlays/searchable-menu";
import { getIconComponent } from "../primitives/icon-options";
import type { HarnessModelMenuProps } from "./harness-model-menu";
import { moveSelectedModelFirst } from "./model-option-order";

type Props = HarnessModelMenuProps & { form?: boolean; fieldLabel?: string };
const profiles = "profiles";
const agentKey = (id: string) => `agent:${id}`;

const choices = (props: Props, group: string): SearchableMenuItem[] => {
  const agent = props.agentOptions.find((a) => agentKey(a.value) === group);
  if (!agent)
    return (props.presets ?? []).map((p) => ({
      id: `profile:${p.id}`,
      label: p.name,
      secondaryLabel: p.description,
      searchText: p.description,
      icon: p.icon ? getIconComponent(p.icon) : Bookmark,
      iconColor: p.color ? `${p.color}.fg` : undefined,
      isSelected: p.id === props.selectedPreset,
      isDisabled: props.isDisabled || p.disabled,
      onSelect: () => {
        if (!props.isDisabled && !p.disabled) props.onPresetChange?.(p.id);
      },
    }));
  const current = props.selectedAgent === agent.value;
  const currentModels = props.isModelsLoading ? undefined : props.modelOptions;
  const models = current ? currentModels : props.browsedModels;
  if (!models)
    return [
      { id: "loading", label: props.browseError ?? props.labels?.modelLoading ?? "Loading models…", isDisabled: true },
    ];
  const selected = (id: string) => current && !props.selectedPreset && props.selectedModel === id;
  const options = models.length
    ? moveSelectedModelFirst(models, (m) => selected(m.value))
    : [{ value: "", label: "Use harness default", description: undefined }];
  return options.map((m) => ({
    id: `model:${m.value}`,
    label: m.label,
    secondaryLabel: m.description,
    icon: Cpu,
    searchText: [m.value, m.description].join(" "),
    isSelected: selected(m.value),
    isDisabled: props.isDisabled || agent.disabled,
    onSelect: () => {
      if (props.isDisabled || agent.disabled) return;
      if (props.onChooseModel) props.onChooseModel(agent.value, m.value);
      else if (current) props.onSelectModel(m.value);
      else props.onSelectAgent(agent.value);
    },
  }));
};

export const profileMenuLists = (props: Props, group: string) => {
  const agents = props.agentOptions.filter((a) => !props.isAgentSwitchDisabled || a.value === props.selectedAgent);
  const items: SearchableMenuItem[] = [
    { id: profiles, label: "Profiles", icon: Bookmark, hasChildren: true, isDisabled: props.isDisabled },
    ...agents.map((a) => ({
      id: agentKey(a.value),
      label: a.label,
      icon: a.icon ?? TerminalIcon,
      hasChildren: true,
      isDisabled: props.isDisabled || a.disabled,
    })),
  ];
  return { items, active: items.find((item) => item.id === group) ?? items[0], children: choices(props, group) };
};

export const HarnessProfileMenu = (props: Props) => {
  const [group, setGroup] = useState(profiles);
  const { items, active, children } = profileMenuLists(props, group);
  const profile = props.presets?.find((p) => p.id === props.selectedPreset);
  const agent = props.agentOptions.find((a) => a.value === props.selectedAgent);
  const model = props.modelOptions.find((m) => m.value === props.selectedModel);
  const label =
    profile?.name ??
    model?.label ??
    (props.offersModels === false ? agent?.label : undefined) ??
    props.labels?.modelSelect ??
    "Select model";
  const profileIcon = profile?.icon ? getIconComponent(profile.icon) : Bookmark;
  const icon = profile ? profileIcon : (agent?.icon ?? TerminalIcon);
  const controlLabel = props.form ? label : (props.labels?.modelSelect ?? "Select model");
  const accessibleName = props.fieldLabel ? `${props.fieldLabel} ${label}` : controlLabel;
  return (
    <SearchableMenu
      trigger={
        <Button
          variant={props.form ? "outline" : "ghost"}
          size={props.size ?? "sm"}
          disabled={props.isDisabled}
          aria-label={accessibleName}
          maxW="full"
        >
          <Icon as={icon} boxSize="3.5" color={profile?.color ? `${profile.color}.fg` : "fg.muted"} />
          <Text as="span" truncate>
            {label}
          </Text>
          <ChevronDown size={14} />
        </Button>
      }
      items={children}
      parentList={{
        items,
        startAtParent: true,
        selectedLabel: active.label,
        selectedIcon: active.icon,
        ariaLabel: "Back to profiles and harnesses",
        showSearch: items.length > 8,
        searchPlaceholder: "Search profiles and harnesses…",
        contentTestId: "workspace-agent-options",
        onSelect: (item) => {
          if (item.isDisabled || props.isDisabled) return;
          setGroup(item.id);
          const id = props.agentOptions.find((a) => agentKey(a.value) === item.id)?.value;
          if (id && id !== props.selectedAgent && !props.onBrowseHarness) props.onSelectAgent(id);
          else props.onBrowseHarness?.(id && id !== props.selectedAgent ? id : "");
        },
      }}
      onOpenChange={({ open }) => {
        if (open) props.onOpenPresets?.();
        else props.onBrowseHarness?.("");
      }}
      contentTestId="workspace-agent-model-options"
      portalled={props.portalled}
      showSearch={children.length > 5}
      searchPlaceholder={
        group === profiles ? "Search profiles…" : (props.labels?.modelSearchPlaceholder ?? "Search models…")
      }
      emptyState={
        <Text p="sm" color="fg.muted">
          No matches
        </Text>
      }
    />
  );
};
