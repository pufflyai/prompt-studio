import { Button, HStack, Icon, Text, useRecipe } from "@chakra-ui/react";
import { AlertMessage, psTheme, ScrollArea } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, TriangleAlert } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type extensions, harnessChoices } from "./catalog";
import { HarnessChoices, WorkChoices } from "./choices";
import type { OnboardingHarness, OnboardingInfo, OnboardingState, OnboardingWorkArea, UpdateOnboarding } from "./types";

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
      <header style={{ paddingInline: "var(--pstdio-space-xl)", paddingBlock: "var(--pstdio-space-lg)" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            width: "100%",
            justifyContent: "space-between",
            gap: "var(--pstdio-space-lg)",
          }}
        >
          <Text textStyle="heading/dialog">{t("onboarding.chooseHarnesses")}</Text>
          <Button size="sm" variant="ghost" onClick={onSkip}>
            {t("onboarding.skip")}
          </Button>
        </div>
      </header>
      <div style={{ flex: "1", padding: "var(--pstdio-space-xl)", position: "relative" }}>
        <Button loading={retry.isPending} onClick={() => retry.mutate()}>
          {t("retry")}
        </Button>
        {error !== dismissed ? (
          <AlertMessage
            size="sm"
            status="error"
            title={error.message}
            position="absolute"
            top="3xl"
            insetInline="md"
            onClose={() => setDismissed(error)}
          />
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
    <Text textStyle="heading/dialog" as="h1" ref={title} tabIndex={-1} outline="none">
      {text}
    </Text>
  );
};
export const Onboarding = (props: OnboardingProps) => {
  const { info, update, onComplete } = props;
  const button = useRecipe({ recipe: psTheme.getRecipe("button") });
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
      <header style={{ paddingInline: "var(--pstdio-space-xl)", paddingBlock: "var(--pstdio-space-lg)" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            width: "100%",
            justifyContent: "space-between",
            gap: "var(--pstdio-space-lg)",
          }}
        >
          <StepHeading
            key={step}
            viewport={viewport}
            text={step === "harnesses" ? t("onboarding.chooseHarnesses") : t("onboarding.chooseWork")}
          />
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => void save({ step: "skip" })}>
            {t("onboarding.skip")}
          </Button>
        </div>
      </header>
      <div style={{ flex: "1", padding: 0, minHeight: 0 }}>
        <ScrollArea h="full" viewportRef={viewport}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              padding: "var(--pstdio-space-xl)",
              gap: "var(--pstdio-space-2xl)",
            }}
          >
            {step === "work" && (
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                {t("onboarding.subtitle")}
              </Text>
            )}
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
          </div>
        </ScrollArea>
      </div>
      <footer
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          padding: "var(--pstdio-space-xl)",
          gap: "var(--pstdio-space-xl)",
          position: "relative",
        }}
      >
        {error && (
          <AlertMessage
            size="sm"
            status="error"
            title={t("onboarding.saveError")}
            position="absolute"
            bottom="100%"
            insetInline="sm"
            zIndex="docked"
            onClose={() => setError(undefined)}
          >
            {error}
          </AlertMessage>
        )}
        {step === "work" && (
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setStep("harnesses")}>
            <ArrowLeft />
            {t("onboarding.back")}
          </Button>
        )}
        {step === "harnesses" && !harnesses.length ? (
          <HStack role="alert" gap="xs" color="fg.warning" flex="1" minW="0" alignItems="flex-start">
            <Icon boxSize="icon-xs" flexShrink="0" mt="3xs">
              <TriangleAlert />
            </Icon>
            <Text textStyle="paragraph/S/regular">{t("onboarding.noHarness")}</Text>
          </HStack>
        ) : (
          <div style={{ flex: "1" }} />
        )}
        <Button
          size="sm"
          css={button({ variant: "primary", size: "sm" })}
          loading={saving}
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
