import { HStack, Icon, Stack, Text } from "@chakra-ui/react";
import { Checkbox, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { harnessChoices, resolveWorkExtensionSections, type WorkExtensionInventory, workChoices } from "./catalog";
import { ExtensionIcon } from "./extension-icon";
import type { OnboardingHarness, OnboardingInfo, OnboardingWorkArea } from "./types";

interface ChoiceCardProps {
  label: string;
  icon: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}
const ChoiceCard = (props: ChoiceCardProps) => {
  const { label, icon, checked, disabled, onChange } = props;
  return (
    <SimpleCard variant="action">
      <SimpleCardBody asChild>
        <Checkbox
          size="sm"
          w="full"
          alignItems="center"
          gap="xs"
          checked={checked}
          disabled={disabled}
          onCheckedChange={({ checked }) => onChange(checked === true)}
          inputProps={{ "aria-label": label }}
        >
          <HStack gap="xs" minW="0">
            {icon}
            <Text textStyle="label/M/regular" whiteSpace="nowrap">
              {label}
            </Text>
          </HStack>
        </Checkbox>
      </SimpleCardBody>
    </SimpleCard>
  );
};
const toggle = <T extends string>(selected: T[], id: T, checked: boolean) =>
  checked ? [...selected, id] : selected.filter((value) => value !== id);

interface HarnessChoicesProps {
  icons?: Partial<Record<OnboardingHarness, string>>;
  selected: OnboardingHarness[];
  detected: OnboardingHarness[];
  detectionPending?: boolean;
  platform: string;
  installed: string[];
  disabled?: boolean;
  onChange: (selected: OnboardingHarness[]) => void;
}
export const HarnessChoices = (props: HarnessChoicesProps) => {
  const { selected, detected, installed, platform, disabled, onChange, icons = {} } = props;
  const { t } = useTranslation("common");
  return (
    <Stack gap="lg">
      {[true, false].map((existing) => {
        const choices = harnessChoices.filter(
          ({ id }) => (detected.includes(id) || installed.includes(`pstdio.harness-${id}`)) === existing,
        );
        if (!choices.length) return null;
        let label = t("onboarding.onThisDevice");
        if (platform === "darwin") label = t("onboarding.onThisMac");
        if (!existing) label = t(props.detectionPending ? "onboarding.loading" : "onboarding.available");
        return (
          <Stack key={String(existing)} gap="xs" role="group" aria-label={label}>
            <Text textStyle="label/S/medium" color="fg.muted">
              {label}
            </Text>
            {choices.map((choice) => (
              <ChoiceCard
                key={choice.id}
                label={choice.name}
                icon={<ExtensionIcon name={icons[choice.id]} />}
                checked={selected.includes(choice.id)}
                disabled={disabled}
                onChange={(checked) => onChange(toggle(selected, choice.id, checked))}
              />
            ))}
          </Stack>
        );
      })}
    </Stack>
  );
};

export const WorkChoices = (props: {
  inventory: WorkExtensionInventory;
  packs?: OnboardingInfo["packs"];
  selected: OnboardingWorkArea[];
  disabled?: boolean;
  onChange: (selected: OnboardingWorkArea[]) => void;
}) => {
  const { selected, inventory, disabled, onChange } = props;
  const { t } = useTranslation("common");
  const sections = resolveWorkExtensionSections(selected, inventory, props.packs);
  return (
    <Stack gap="xl">
      <Stack gap="xs" role="group" aria-label={t("onboarding.workAreas")}>
        {workChoices.map((choice) => (
          <ChoiceCard
            key={choice.id}
            label={t(`onboarding.${choice.key}`)}
            icon={
              <Icon boxSize="icon-xs" color="fg.muted">
                <choice.icon />
              </Icon>
            }
            checked={selected.includes(choice.id)}
            disabled={disabled}
            onChange={(checked) => onChange(toggle(selected, choice.id, checked))}
          />
        ))}
      </Stack>
      <Stack gap="md">
        {Object.entries(sections).map(([section, entries]) => {
          const label = t(`onboarding.${section}`);
          return (
            <Stack key={section} as="section" aria-label={label} gap="xs">
              <Text as="h2" textStyle="label/S/medium" color="fg.muted">
                {label}
              </Text>
              <SimpleCard>
                <SimpleCardBody>
                  <Stack gap="xs">
                    {entries.map(({ key, name, icon }) => (
                      <HStack key={key} gap="xs">
                        <ExtensionIcon name={icon ?? undefined} size="xs" />
                        <Text textStyle="label/S/regular">{name}</Text>
                      </HStack>
                    ))}
                    {!entries.length && (
                      <Text textStyle="label/S/regular" color="fg.muted">
                        {t("onboarding.noExtensions")}
                      </Text>
                    )}
                  </Stack>
                </SimpleCardBody>
              </SimpleCard>
            </Stack>
          );
        })}
      </Stack>
    </Stack>
  );
};
