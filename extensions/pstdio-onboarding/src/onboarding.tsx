import { useMutation } from "@tanstack/react-query";
import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { ArrowLeft, ArrowRight, TriangleAlert, X } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type extensions, harnessChoices } from "./catalog";
import { HarnessChoices, WorkChoices } from "./choices";
import type { OnboardingHarness, OnboardingInfo, OnboardingState, OnboardingWorkArea, UpdateOnboarding } from "./types";

const SetupError = ({
  title,
  children,
  placement,
  onDismiss,
}: {
  title: string;
  children?: ReactNode;
  placement: "load" | "save";
  onDismiss(): void;
}) => (
  <div className="onboarding-error" data-placement={placement} role="alert">
    <TriangleAlert size={16} aria-hidden />
    <div>
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
    </div>
    <Button data-size="2xs" data-variant="ghost" aria-label="Dismiss" onClick={onDismiss}>
      <X size={14} aria-hidden />
    </Button>
  </div>
);

interface OnboardingLoadErrorProps {
  error: Error;
  onRetry: () => Promise<void>;
  onSkip: () => void;
}
export const OnboardingLoadError = (props: OnboardingLoadErrorProps) => {
  const { error, onRetry, onSkip } = props;
  const { t } = useTranslation("common");
  const retry = useMutation({ mutationFn: onRetry });
  const [dismissed, setDismissed] = useState<Error>();
  return (
    <>
      <header className="onboarding-header">
        <h1>{t("onboarding.chooseHarnesses")}</h1>
        <Button data-size="sm" data-variant="ghost" onClick={onSkip}>
          {t("onboarding.skip")}
        </Button>
      </header>
      <div className="onboarding-load-error">
        <Button disabled={retry.isPending} aria-busy={retry.isPending || undefined} onClick={() => retry.mutate()}>
          {t("retry")}
        </Button>
        {error !== dismissed ? (
          <SetupError title={error.message} placement="load" onDismiss={() => setDismissed(error)} />
        ) : null}
      </div>
    </>
  );
};

interface OnboardingProps {
  extensionChoices?: typeof extensions;
  harnessIcons?: Partial<Record<OnboardingHarness, string>>;
  info: OnboardingInfo;
  update: (request: UpdateOnboarding) => Promise<OnboardingState>;
  onComplete: () => void;
}
const StepHeading = (props: { text: string; viewport: RefObject<HTMLDivElement | null> }) => {
  const { text, viewport } = props;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
    viewport.current?.scrollTo({ top: 0 });
  }, [viewport]);
  return (
    <h1 ref={title} tabIndex={-1}>
      {text}
    </h1>
  );
};
export const Onboarding = (props: OnboardingProps) => {
  const { info, update, onComplete } = props;
  const { t } = useTranslation("common");
  const [step, setStep] = useState<"harnesses" | "work">("harnesses");
  const [harnesses, setHarnesses] = useState(
    info.state.harnesses ??
      harnessChoices
        .filter(
          ({ id }) => info.detectedHarnesses.includes(id) || info.installedExtensions.includes(`pstdio.harness-${id}`),
        )
        .map(({ id }) => id),
  );
  const [workAreas, setWorkAreas] = useState<OnboardingWorkArea[]>(info.state.workAreas ?? ["coding"]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const viewport = useRef<HTMLDivElement>(null);
  const save = async (request: UpdateOnboarding) => {
    setSaving(true);
    setError(undefined);
    try {
      await update(request);
      if (request.step === "harnesses") setStep("work");
      else onComplete();
    } catch (error) {
      setError(error instanceof Error ? error.message : t("onboarding.saveError"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <header className="onboarding-header">
        <StepHeading
          key={step}
          viewport={viewport}
          text={step === "harnesses" ? t("onboarding.chooseHarnesses") : t("onboarding.chooseWork")}
        />
        <Button data-size="sm" data-variant="ghost" disabled={saving} onClick={() => void save({ step: "skip" })}>
          {t("onboarding.skip")}
        </Button>
      </header>
      <ScrollArea className="onboarding-scroll">
        <ScrollAreaViewport ref={viewport}>
          <ScrollAreaContent className="onboarding-content">
            {step === "work" && <p className="onboarding-subtitle">{t("onboarding.subtitle")}</p>}
            {step === "harnesses" ? (
              <HarnessChoices
                icons={props.harnessIcons}
                disabled={saving}
                selected={harnesses}
                detected={info.detectedHarnesses}
                installed={info.installedExtensions}
                platform={info.platform}
                onChange={setHarnesses}
              />
            ) : (
              <WorkChoices
                choices={props.extensionChoices}
                disabled={saving}
                installed={info.installedExtensions}
                selected={workAreas}
                onChange={setWorkAreas}
              />
            )}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="vertical">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
      <footer className="onboarding-footer">
        {error && (
          <SetupError title={t("onboarding.saveError")} placement="save" onDismiss={() => setError(undefined)}>
            {error}
          </SetupError>
        )}
        {step === "work" && (
          <Button data-size="sm" data-variant="ghost" disabled={saving} onClick={() => setStep("harnesses")}>
            <ArrowLeft />
            {t("onboarding.back")}
          </Button>
        )}
        {step === "harnesses" && !harnesses.length ? (
          <div className="onboarding-warning" role="alert">
            <TriangleAlert size={14} aria-hidden />
            <p>{t("onboarding.noHarness")}</p>
          </div>
        ) : (
          <div style={{ flex: "1" }} />
        )}
        <Button
          className="onboarding-submit"
          data-size="sm"
          data-variant="primary"
          disabled={saving}
          aria-busy={saving || undefined}
          onClick={() =>
            void save(step === "harnesses" ? { step: "harnesses", harnesses } : { step: "complete", workAreas })
          }
        >
          {step === "harnesses" ? t("onboarding.continue") : t("onboarding.finish")}
          <ArrowRight />
        </Button>
      </footer>
    </>
  );
};
