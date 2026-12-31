import { type CanvasFrame, type CanvasMeta, type CanvasRender, composePreview } from "@pstdio/canvas";

type Example = CanvasFrame | CanvasRender;

// Keep each example's own decorators and component when several subjects share one canvas.
export const frame = (meta: CanvasMeta, example: Example) => {
  const { Component, args, controls, description } = composePreview(example, meta);
  return {
    args,
    controls,
    description: description ?? meta.description,
    render: (props: CanvasFrame["args"]) => <Component {...props} />,
  };
};

// The Frame editor stays reachable even when a dialog covers the entire preview.
export const variants = (meta: CanvasMeta, states: Record<string, Example>) => {
  const choices = Object.entries(states).map(([label, example]) => ({
    label,
    ...composePreview(example, meta),
  }));
  const options = choices.map(({ label }) => ({ label, value: label }));
  return {
    // Expose the shared dismiss callback to Canvas so closing a dialog still closes the frame.
    args: { example: choices[0].label, ...(meta.args?.onClose ? { onClose: meta.args.onClose } : {}) },
    controls: { example: { type: "select", label: "Example", options } },
    render: ({ example, ...callbacks }: { example: string }) => {
      const { Component } = choices.find((choice) => choice.label === example) ?? choices[0];
      return <Component key={example} {...callbacks} />;
    },
  } satisfies CanvasFrame;
};
