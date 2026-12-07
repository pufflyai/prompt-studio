import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check } from "lucide-react";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { extensions, harnessChoices, workChoices } from "./catalog";
import { ExtensionIcon } from "./extension-icon";
import { type OnboardingHarness, type OnboardingWorkArea, onboardingExtensions } from "./types";

interface ChoiceCardProps {
  label: string;
  icon: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}
const ChoiceCard = (props: ChoiceCardProps) => {
  const { label, icon, checked, disabled, onChange } = props;
  const id = useId();
  return (
    <label className="onboarding-choice" htmlFor={id} data-disabled={disabled || undefined}>
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(checked) => onChange(checked === true)}>
        <CheckboxIndicator>
          <Check size={14} aria-hidden />
        </CheckboxIndicator>
      </Checkbox>
      <span className="onboarding-choice-label">
        {icon}
        <span>{label}</span>
      </span>
    </label>
  );
};
const toggle = <T extends string>(selected: T[], id: T, checked: boolean) =>
  checked ? [...selected, id] : selected.filter((value) => value !== id);

interface HarnessChoicesProps {
  icons?: Partial<Record<OnboardingHarness, string>>;
  selected: OnboardingHarness[];
  detected: OnboardingHarness[];
  platform: string;
  installed: string[];
  disabled?: boolean;
  onChange: (selected: OnboardingHarness[]) => void;
}
export const HarnessChoices = (props: HarnessChoicesProps) => {
  const { selected, detected, installed, platform, disabled, onChange, icons = {} } = props;
  const { t } = useTranslation("common");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-2xl)" }}>
      {[true, false].map((existing) => {
        const choices = harnessChoices.filter(
          ({ id }) => (detected.includes(id) || installed.includes(`pstdio.harness-${id}`)) === existing,
        );
        if (!choices.length) return null;
        let label = t("onboarding.onThisDevice");
        if (platform === "darwin") label = t("onboarding.onThisMac");
        if (!existing) label = t("onboarding.available");
        return (
          <fieldset key={String(existing)} className="onboarding-choice-section">
            <legend>{label}</legend>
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
          </fieldset>
        );
      })}
    </div>
  );
};

export const WorkChoices = (props: {
  choices?: typeof extensions;
  selected: OnboardingWorkArea[];
  installed: string[];
  disabled?: boolean;
  onChange: (selected: OnboardingWorkArea[]) => void;
}) => {
  const { selected, installed, disabled, onChange, choices = extensions } = props;
  const { t } = useTranslation("common");
  const names = [
    ...new Set([
      ...Object.keys(choices).filter((name) => installed.includes(`pstdio.${name}`)),
      ...onboardingExtensions(selected),
    ]),
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-3xl)" }}>
      <fieldset className="onboarding-choice-section" aria-label={t("onboarding.workAreas")}>
        {workChoices.map((choice) => (
          <ChoiceCard
            key={choice.id}
            label={t(`onboarding.${choice.key}`)}
            icon={
              <span className="onboarding-work-icon" aria-hidden>
                <choice.icon />
              </span>
            }
            checked={selected.includes(choice.id)}
            disabled={disabled}
            onChange={(checked) => onChange(toggle(selected, choice.id, checked))}
          />
        ))}
      </fieldset>
      <section className="onboarding-extensions" aria-label={t("onboarding.extensions")}>
        {[true, false].map((existing) => {
          const group = names.filter((name) => installed.includes(`pstdio.${name}`) === existing);
          if (!group.length) return null;
          return (
            <div
              key={String(existing)}
              style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}
            >
              <p className="onboarding-extension-group">
                {t(existing ? "onboarding.installed" : "onboarding.extensions")}
              </p>
              <div className="onboarding-extension-list">
                {group.map((name) => {
                  const entry = choices[name];
                  return (
                    <div key={name} style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                      <ExtensionIcon name={entry.icon} size="xs" />
                      <span>{entry.name}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
};
