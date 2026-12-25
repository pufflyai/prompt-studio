const field = (value: unknown, name: string) => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`The preview tour needs a nonempty ${name}.`);
  return value.trim();
};

export function parseTour(value: unknown) {
  if (!value || typeof value !== "object" || !("steps" in value) || !Array.isArray(value.steps) || !value.steps.length)
    throw new Error("Provide a preview tour with at least one step.");
  const optional = (name: "title" | "reference") =>
    name in value ? field((value as Record<string, unknown>)[name], name) : undefined;
  return {
    title: optional("title"),
    reference: optional("reference"),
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

/** Reads one tour, or a list of titled tours when a preview combines several changes. */
export function parseTours(value: unknown): Tour[] {
  if (!Array.isArray(value)) return [parseTour(value)];
  if (!value.length) throw new Error("Provide at least one preview tour.");
  const tours = value.map(parseTour);
  if (tours.length > 1 && tours.some((tour) => !tour.title))
    throw new Error("Give every preview tour a title so reviewers can choose one.");
  return tours;
}

export const encodeTours = (value: unknown) => Buffer.from(JSON.stringify(parseTours(value))).toString("base64url");

export interface TourChoice {
  title?: string;
  reference?: string;
  seen: boolean;
}

export const readTours = () => {
  const encoded = process.env.PSTDIO_PREVIEW_TOUR;
  if (!encoded) throw new Error("Set up the demo with bun run demo --tour <file.json> before launching a preview.");
  return parseTours(JSON.parse(Buffer.from(encoded, "base64url").toString()));
};
