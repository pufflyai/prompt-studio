import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { type ParameterDefinition, ParameterFields, type ParameterValues } from "@pstdio/ui-core/parameter-form";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { Gallery } from "../gallery-frame";

const models = [
  { value: "standard", label: "Standard" },
  { value: "reasoning", label: "Reasoning" },
  { value: "fast", label: "Fast" },
];

const fields: ParameterDefinition[] = [
  { id: "title", label: "Name", kind: "text", required: true },
  {
    id: "model",
    label: "Model",
    kind: "lookup",
    required: true,
    async load(query, { signal }) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      signal.throwIfAborted();
      if (query === "offline") throw new Error("Offline");
      return models.filter(({ label }) => label.toLowerCase().includes(query.toLowerCase()));
    },
  },
  {
    id: "policy",
    label: "Policy",
    kind: "select",
    options: [
      { value: "standard", label: "Standard review" },
      {
        value: "detailed",
        label:
          "Check accessibility, keyboard focus, contrast, document order, and every supported interaction in the narrow dashboard layout",
      },
    ],
  },
  { id: "date", label: "Run date", kind: "date", min: "2026-07-01", max: "2027-01-31" },
  { id: "parallel", label: "Parallel runs", kind: "number", min: 1, max: 8 },
  { id: "token", label: "Access token", kind: "password" },
  { id: "review", label: "Require review", kind: "boolean" },
  { id: "context", label: "Context files", kind: "files", multiple: true },
  { id: "prompt", label: "Instructions", kind: "multiline" },
];

const Example = ({ theme }: { theme: CanvasTheme }) => {
  const [values, setValues] = useState<ParameterValues>({
    title: "Review changes",
    parallel: 2,
    review: true,
    date: "2026-12-08",
  });
  const [saved, setSaved] = useState("");
  return (
    <Gallery canvasTheme={theme} title="Parameters">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSaved([values.title, values.date].filter(Boolean).join(" · "));
        }}
      >
        <ParameterFields
          fields={fields}
          values={values}
          onChange={(id, value) => {
            setSaved("");
            setValues((current) => ({ ...current, [id]: value }));
          }}
        />
        <Button type="submit">Run</Button>
        {saved && <output>Running {saved}</output>}
      </form>
    </Gallery>
  );
};
export default { title: "Recipes/Parameter form" } satisfies CanvasMeta;
export const Form = { render: (_args, { theme }) => <Example theme={theme} /> } satisfies CanvasFrame;
