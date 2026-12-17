import { Button, Flex, Icon, Input, Popover, Portal, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { getIconComponent } from "@pstdio/ui";
import { useState } from "react";
import { periodBounds, presets } from "./monitoring-period";
import type { Translate } from "./workspace-monitoring-ui";

interface PeriodProps {
  range: string;
  onChange: (value: string) => void;
  t: Translate;
}

const stamp = (time: number) => new Date(time).toISOString().slice(0, 16);
const timestamp = (value: string) => Date.parse(`${value}Z`);

export function MonitoringPeriodPicker({ range, onChange, t }: PeriodProps) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const now = Date.now();
  const bounds = periodBounds(range, now);
  const selected = presets.find(([key]) => key === range);
  const label = t("cloud-workspaces.time-range", "Time range");
  const title = selected ? t(`cloud-workspaces.${selected[2]}`, selected[3]) : undefined;
  const dates = bounds
    ? `${[stamp(bounds.from), stamp(bounds.to)].map((value) => value.replace("T", " ")).join(" – ")} UTC`
    : undefined;
  const candidate = `${timestamp(from)}:${timestamp(to)}`;
  const valid = !!periodBounds(candidate, now);
  function choose(value: string) {
    setOpen(false);
    onChange(value);
  }
  return (
    <Popover.Root
      open={open}
      positioning={{ placement: "bottom-end" }}
      onOpenChange={({ open }) => {
        if (open) {
          setFrom(stamp(Math.ceil((bounds?.from ?? now - 3600000) / 60000) * 60000));
          setTo(stamp(bounds?.to ?? now));
        }
        setOpen(open);
      }}
    >
      <Popover.Trigger asChild>
        <Button
          variant="outline"
          size="sm"
          maxW="full"
          aria-label={`${label} · ${title ?? dates ?? label}`}
          title={dates}
        >
          <Icon as={getIconComponent("clock")} />
          <Text as="span" truncate>
            {title ? `${title} · UTC` : (dates ?? label)}
          </Text>
        </Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content w="sm" maxW="calc(100vw - 1rem)" maxH="calc(100dvh - 1rem)" overflowY="auto">
            <Popover.Body>
              <Stack gap="md">
                <Popover.Title>{label}</Popover.Title>
                <SimpleGrid columns={2} gap="xs">
                  {presets.map(([value, , key, text]) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={value === range ? "subtle" : "ghost"}
                      justifyContent="start"
                      aria-pressed={value === range}
                      onClick={() => choose(value)}
                    >
                      {t(`cloud-workspaces.${key}`, text)}
                    </Button>
                  ))}
                </SimpleGrid>
                <Stack gap="sm" borderTopWidth="1px" pt="md">
                  <Text textStyle="label/M/medium">{t("cloud-workspaces.custom-range", "Custom range · UTC")}</Text>
                  <Flex as="label" align="center" gap="sm">
                    <Text minW="12">{t("cloud-workspaces.range-from", "From")}</Text>
                    <Input
                      type="datetime-local"
                      size="sm"
                      value={from}
                      max={to}
                      onChange={(event) => setFrom(event.target.value)}
                    />
                  </Flex>
                  <Flex as="label" align="center" gap="sm">
                    <Text minW="12">{t("cloud-workspaces.range-to", "To")}</Text>
                    <Input
                      type="datetime-local"
                      size="sm"
                      value={to}
                      max={stamp(now)}
                      onChange={(event) => setTo(event.target.value)}
                    />
                  </Flex>
                  {!valid && (
                    <Text role="status" textStyle="label/S/regular">
                      {t(
                        "cloud-workspaces.range-invalid",
                        "Choose a start before the end, both within the last 7 days.",
                      )}
                    </Text>
                  )}
                  <Button alignSelf="end" size="sm" disabled={!valid} onClick={() => choose(candidate)}>
                    {t("cloud-workspaces.range-apply", "Apply range")}
                  </Button>
                </Stack>
              </Stack>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
}
