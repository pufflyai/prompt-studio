import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { ArrowRight, Check } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { Rect } from "./anchor";
import { placement } from "./position";

export interface OnboardingTourProps {
  anchor: Rect | null;
  instruction: string;
  step: number;
  total: number;
  label: string;
  focusCard?: boolean;
  onNext?: () => void;
  onClose: () => void;
}

function Spotlight({ rect }: { rect: Rect }) {
  // The dashboard and tour run separate React roots with independent ID counters.
  const mask = `psdev-spotlight-${useId()}`;
  const x = rect.x - 5;
  const y = rect.y - 5;
  const width = rect.width + 10;
  const height = rect.height + 10;
  return (
    <Box position="absolute" inset="0" aria-hidden color="blackAlpha.600">
      <svg width="100%" height="100%" aria-hidden="true">
        <mask id={mask}>
          <rect width="100%" height="100%" fill="white" />
          <rect x={x} y={y} width={width} height={height} rx="6" fill="black" />
        </mask>
        <rect width="100%" height="100%" mask={`url(#${mask})`} fill="currentColor" />
        <rect x={x} y={y} width={width} height={height} rx="6" stroke="white" strokeWidth="2" fill="none" />
      </svg>
    </Box>
  );
}

export function OnboardingTour(props: OnboardingTourProps) {
  const { anchor, instruction, step, total, label, focusCard, onNext, onClose } = props;
  const card = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<ReturnType<typeof placement>>();
  const last = step === total;
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const update = () => setPosition(placement(anchor, el.offsetWidth, el.offsetHeight));
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [anchor]);

  useLayoutEffect(() => {
    if (focusCard && document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, [focusCard]);

  const arrow = position?.arrow;
  return (
    <Box position="fixed" inset="0" zIndex="max" pointerEvents="none" data-preview-tour="">
      {anchor && <Spotlight rect={anchor} />}
      <Stack
        ref={card}
        role="region"
        tabIndex={-1}
        aria-label={label}
        aria-live="polite"
        position="absolute"
        pointerEvents="auto"
        left={`${position?.left ?? 0}px`}
        top={`${position?.top ?? 0}px`}
        w="xs"
        maxW="calc(100vw - 24px)"
        maxH={position?.maxHeight === undefined ? "calc(100dvh - 24px)" : `${position.maxHeight}px`}
        gap="0"
        bg="bg.panel"
        color="fg"
        borderWidth="1px"
        borderColor="border"
        borderRadius="sm"
        shadow="lg"
        opacity={position ? 1 : 0}
        overflowWrap="anywhere"
      >
        {arrow && (
          <Box
            aria-hidden
            position="absolute"
            bg="bg.panel"
            boxSize="3"
            borderTopWidth="1px"
            borderLeftWidth="1px"
            borderColor="border"
            rotate={arrow.rotate}
            translate="-50% -50%"
            left={`${arrow.left - 1}px`}
            top={`${arrow.top - 1}px`}
          />
        )}
        <ScrollArea minH="0" contentProps={{ padding: "md", paddingBottom: "sm" }}>
          <Text textStyle="paragraph/M/regular">{instruction}</Text>
        </ScrollArea>
        <HStack justify="space-between" gap="xs" ps="md" pe="sm" pb="sm" flexShrink="0">
          <Text textStyle="label/S/medium" color="fg.muted">
            {step} / {total}
          </Text>
          <HStack gap="xs">
            {!last && (
              <Button size="sm" variant="ghost" onClick={onClose}>
                Skip tour
              </Button>
            )}
            {last && (
              <Button size="sm" variant="solid" onClick={onClose}>
                Finish
                <Check />
              </Button>
            )}
            {!last && onNext && (
              <Button size="sm" variant="solid" onClick={onNext}>
                Next
                <ArrowRight />
              </Button>
            )}
          </HStack>
        </HStack>
      </Stack>
    </Box>
  );
}
