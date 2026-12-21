const field = (value: unknown, name: string) => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`The preview tour needs a nonempty ${name}.`);
  return value.trim();
};

export function parseTour(value: unknown) {
  if (!value || typeof value !== "object" || !("steps" in value) || !Array.isArray(value.steps) || !value.steps.length)
    throw new Error("Provide a preview tour with at least one step.");
  return {
    setup: field("setup" in value && value.setup, "setup"),
    steps: value.steps.map((step, index) => ({
      target: field(step?.target, `target selector for step ${index + 1}`),
      view: step?.view === undefined ? undefined : field(step.view, `view for step ${index + 1}`),
      action: field(step?.action, `action for step ${index + 1}`),
      recovery: step?.recovery === undefined ? undefined : field(step.recovery, `recovery for step ${index + 1}`),
    })),
  };
}

export type Tour = ReturnType<typeof parseTour>;

export const encodeTour = (value: unknown) => Buffer.from(JSON.stringify(parseTour(value))).toString("base64url");

export const readTour = () => {
  const encoded = process.env.PSTDIO_PREVIEW_TOUR;
  if (!encoded) throw new Error("Set up the demo with bun run demo --tour <file.json> before launching a preview.");
  return parseTour(JSON.parse(Buffer.from(encoded, "base64url").toString()));
};

// Validate direct Cloud launches before installing or building anything.
if (import.meta.main) readTour();
