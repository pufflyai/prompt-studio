import { Button, HStack, Icon, IconButton, NativeSelect, Popover, Portal, Stack, Text } from "@chakra-ui/react";
import { resolveIconComponent, Tooltip } from "@pstdio/ui";
import { useEffect, useRef, useState } from "react";
import { changeGrouping, defaultDisplay, type MemoryDisplay, readDisplay } from "./memory-display";
import type { Client, Translate } from "./shared";

const DisplayIcon = resolveIconComponent("settings-2");
const scope = { scope: "device" } as const;
const preference = "memories.display";

export function useMemoryDisplay(preferences?: Client["preferences"]) {
  const [display, setDisplay] = useState(defaultDisplay);
  const [failed, setFailed] = useState(false);
  const pending = useRef(Promise.resolve());
  const changed = useRef(false);
  useEffect(() => {
    if (!preferences) return;
    let active = true;
    preferences.get(preference, scope).then(
      (value) => {
        if (active && !changed.current) setDisplay(readDisplay(value));
      },
      () => {
        if (active && !changed.current) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [preferences]);
  const change = (next: MemoryDisplay) => {
    changed.current = true;
    setDisplay(next);
    if (!preferences) return;
    pending.current = pending.current
      .then(async () => {
        await preferences.set(preference, next, scope);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  };
  return { display, change, failed };
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
}
function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <HStack as="label" justify="space-between" gap="xs">
      <Text textStyle="label/S/regular">{label}</Text>
      <NativeSelect.Root size="xs" width="55%">
        <NativeSelect.Field
          aria-label={label}
          value={value}
          onChange={(event) => {
            const option = options.find((item) => item.value === event.currentTarget.value);
            if (option) onChange(option.value);
          }}
        >
          {options.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
    </HStack>
  );
}

export function MemoryDisplayMenu({
  display,
  change,
  t,
}: {
  display: MemoryDisplay;
  change(display: MemoryDisplay): void;
  t: Translate;
}) {
  const grouping: ChoiceProps<MemoryDisplay["group"]>["options"] = [
    { value: "category", label: t("agents.memoryCategory", "Category") },
    { value: "added", label: t("agents.dateAdded", "Date added") },
    { value: "none", label: t("agents.noGrouping", "None") },
  ];
  const trigger = useRef<HTMLButtonElement>(null);
  const title = t("agents.memoryDisplay", "Display settings");
  return (
    <Popover.Root positioning={{ placement: "bottom-end", getAnchorElement: () => trigger.current }}>
      <Tooltip content={title}>
        <Popover.Trigger asChild>
          <IconButton ref={trigger} size="sm" variant="ghost" aria-label={title} marginStart="auto">
            {DisplayIcon && <Icon as={DisplayIcon} />}
          </IconButton>
        </Popover.Trigger>
      </Tooltip>
      <Portal>
        <Popover.Positioner>
          <Popover.Content width="min(19rem, calc(100vw - 2rem))">
            <Stack gap="sm" padding="sm">
              <HStack justify="space-between">
                <Popover.Title textStyle="label/S/medium">{t("agents.displayTitle", "Display")}</Popover.Title>
                <Button size="2xs" variant="ghost" onClick={() => change(defaultDisplay)}>
                  {t("agents.reset", "Reset")}
                </Button>
              </HStack>
              <Choice
                label={t("agents.groupBy", "Group by")}
                value={display.group}
                options={grouping}
                onChange={(group) => change(changeGrouping(display, group))}
              />
              {display.group !== "none" && (
                <Choice
                  label={t("agents.subgroupBy", "Subgroup by")}
                  value={display.subgroup}
                  options={grouping.filter((item) => item.value !== display.group)}
                  onChange={(subgroup) => change({ ...display, subgroup })}
                />
              )}
              <Choice<MemoryDisplay["order"]>
                label={t("agents.dateAdded", "Date added")}
                value={display.order}
                options={[
                  { value: "newest", label: t("agents.newest", "Newest first") },
                  { value: "oldest", label: t("agents.oldest", "Oldest first") },
                ]}
                onChange={(order) => change({ ...display, order })}
              />
            </Stack>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
}
