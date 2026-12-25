import { Badge, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { ExtensionViewRenderContext } from "@pstdio/sdk/extensions";
import {
  AlertMessage,
  PopoverHeader,
  ReadErrorRecovery,
  ScrollArea,
  SettingsContentSkeleton,
  Switch,
} from "@pstdio/ui";
import { Check, RotateCcw, Wrench } from "lucide-react";
import type { TourChoice } from "../tour/model";
import { type Flags, flagDefinitions } from "./definitions";

interface FlagControl {
  pending?: boolean;
  onChange: (checked: boolean) => void;
  failure?: { message: string; dismiss(): void; retry(): void } | null;
}

interface FeatureFlagsProps {
  t: ExtensionViewRenderContext["t"];
  flags?: Flags;
  error?: string;
  onRetry: () => void;
  tours?: TourChoice[];
  onStartTour?: (index: number) => void;
  controls: Record<keyof Flags, FlagControl>;
}

export const FeatureFlags = (props: FeatureFlagsProps) => {
  const { t, flags, error, onRetry, controls, tours = [], onStartTour } = props;
  const alert = (message: string, retry: () => void, onDismiss: () => void) => (
    <AlertMessage
      compact
      position="absolute"
      insetInline="0"
      width="full"
      maxH="4rem"
      status="error"
      title={message}
      onClose={onDismiss}
      closeLabel={t("flags.dismiss", "Dismiss alert")}
      endElement={
        <Button size="xs" onClick={retry}>
          {t("flags.retry", "Retry")}
        </Button>
      }
    />
  );
  return (
    <Stack gap="0" maxH="100dvh" minH="0" overflow="hidden">
      <PopoverHeader
        flexShrink="0"
        icon={<Wrench size="1em" />}
        title={t("devTools.title", "Dev tools")}
        actions={
          tours.length === 1 && (
            <Button size="xs" variant="outline" onClick={() => onStartTour?.(0)}>
              <RotateCcw />
              {t("devTools.restartTour", "Restart tour")}
            </Button>
          )
        }
      />
      <ScrollArea minH="0" contentProps={{ paddingX: "md", paddingBottom: "md" }}>
        {tours.length > 1 && (
          <Stack gap="xs" mb="md">
            <Text textStyle="label/M/medium">{t("devTools.reviewTours", "Review tours")}</Text>
            {tours.map((tour, index) => (
              <Button
                key={tour.title}
                size="sm"
                variant="outline"
                h="auto"
                py="xs"
                justifyContent="space-between"
                textAlign="start"
                whiteSpace="normal"
                onClick={() => onStartTour?.(index)}
              >
                <Stack gap="0" minW="0">
                  <Text textStyle="label/S/medium">{tour.title}</Text>
                  {tour.reference && (
                    <Text textStyle="paragraph/S/regular" color="fg.muted">
                      {tour.reference}
                    </Text>
                  )}
                </Stack>
                {tour.seen && (
                  <Badge colorPalette="green">
                    <Check size="1em" />
                    {t("devTools.tourSeen", "Seen")}
                  </Badge>
                )}
              </Button>
            ))}
          </Stack>
        )}
        <Stack gap="xs">
          <Text textStyle="label/M/medium">{t("flags.title", "Feature flags")}</Text>
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            {t("flags.scope", "Changes apply to all projects on this installation.")}
          </Text>
          {flags &&
            flagDefinitions.map(({ key, name: label, description }) => {
              const name = t(...label);
              const { pending, onChange, failure } = controls[key];
              const checked = pending ?? flags[key] === true;
              return (
                <HStack key={key} gap="md" justify="space-between">
                  <Stack flex="1" minW="0" minH="4rem" justify="center" position="relative">
                    <Stack gap="2xs" visibility={failure ? "hidden" : "visible"}>
                      <Text textStyle="label/S/medium">{name}</Text>
                      <Text textStyle="paragraph/S/regular" color="fg.muted">
                        {t(...description)}
                      </Text>
                    </Stack>
                    {failure && alert(`${name} — ${failure.message}`, failure.retry, failure.dismiss)}
                  </Stack>
                  <Switch
                    checked={checked}
                    inputProps={{ "aria-label": name, checked }}
                    onCheckedChange={({ checked }) => onChange(checked)}
                  />
                </HStack>
              );
            })}
          {!flags && !error && <SettingsContentSkeleton />}
          {error && <ReadErrorRecovery title={error} retry={onRetry} retryLabel={t("flags.retry", "Retry")} />}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
