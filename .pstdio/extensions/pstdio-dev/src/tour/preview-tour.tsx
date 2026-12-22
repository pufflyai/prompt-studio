import { useEffect, useState } from "react";
import type { Rect } from "./anchor";
import type { Tour } from "./model";
import { OnboardingTour } from "./onboarding-tour";
import { followTarget } from "./target";

interface PreviewTourProps {
  tour: Tour;
  onClose: () => void;
}

interface TipProps extends PreviewTourProps {
  index: number;
  focusCard: boolean;
  advance: (manual: boolean) => void;
}

function Tip(props: TipProps) {
  const { tour, index, advance, focusCard, onClose } = props;
  const step = tour.steps[index];
  const next = tour.steps[index + 1];
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [problem, setProblem] = useState("");
  const [canAdvance, setCanAdvance] = useState(false);
  useEffect(() => {
    let wait: number;
    const stop = followTarget(step, (event) => {
      clearTimeout(wait);
      if ("clicked" in event) return advance(false);
      if ("invalid" in event) {
        setAnchor(null);
        setProblem("This control is unavailable.");
        return;
      }
      setAnchor(event.rect);
      if (event.rect) setProblem("");
      else wait = window.setTimeout(() => setProblem(step.recovery ?? step.action), index === 0 ? 12000 : 1500);
    });
    return () => {
      clearTimeout(wait);
      stop();
    };
  }, [step, index, advance]);

  useEffect(() => {
    if (!next) return;
    // Never scroll to the next control or listen for its clicks until its step starts.
    return followTarget(next, (event) => setCanAdvance("rect" in event && !!event.rect), "observe");
  }, [next]);

  if (!anchor && !problem) return null;
  return (
    <OnboardingTour
      label="Preview tour"
      anchor={anchor}
      instruction={anchor ? step.action : problem}
      step={index + 1}
      total={tour.steps.length}
      focusCard={focusCard}
      onClose={onClose}
      onNext={canAdvance ? () => advance(true) : undefined}
    />
  );
}

export function PreviewTour(props: PreviewTourProps) {
  const { tour, onClose } = props;
  const [step, setStep] = useState({ index: 0, focusCard: false });
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [onClose]);
  const advance = (manual: boolean) => {
    const index = step.index + 1;
    if (index === tour.steps.length) onClose();
    else setStep({ index, focusCard: manual });
  };
  return <Tip key={step.index} {...props} {...step} advance={advance} />;
}
