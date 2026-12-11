export function learningProposalTextFields(values: { source: string; before: string; after: string }) {
  return [
    { id: "source", name: "Source request excerpts", defaultValue: values.source },
    { id: "before", name: "Current approved memory at review", defaultValue: values.before || "(Empty)" },
    { id: "after", name: "Proposed memory", defaultValue: values.after || "(Empty)" },
  ].map((field) => ({ ...field, type: "text" as const, readOnly: true, singleLine: false }));
}

export const learningProposalDecision = {
  id: "decision",
  type: "selection" as const,
  name: "Decision",
  description: "Approval applies this exact proposal only if the memory and learning policy still match.",
  options: [
    { id: "approve", name: "Approve proposed memory" },
    { id: "reject", name: "Reject proposed memory" },
  ],
  defaultValue: "",
  clearable: true,
};
