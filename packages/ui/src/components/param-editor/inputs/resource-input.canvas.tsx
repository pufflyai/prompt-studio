import { Container } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { ParamEditor } from "../param-editor";
import type { ResourceParam } from "../param-editor.types";
import { ParamEditorRow } from "../param-editor-row";

const status: ResourceParam = {
  id: "status",
  name: "Status",
  type: "resource",
  editable: true,
  defaultValue: "in-progress",
  options: [
    { id: "todo", name: "To do", icon: "circle", color: "gray" },
    { id: "in-progress", name: "In progress", icon: "clock", color: "blue" },
    { id: "done", name: "Done", icon: "check-circle", color: "green" },
  ],
};
const tags: ResourceParam = {
  id: "priority",
  name: "Priority",
  type: "resource",
  editable: true,
  multiSelect: true,
  placeholder: "Add priority",
  defaultValue: ["high"],
  options: [
    { id: "low", name: "Low", icon: "flag", color: "gray" },
    { id: "high", name: "High", icon: "flame", color: "orange" },
    { id: "urgent", name: "Urgent", icon: "alert-triangle", color: "red" },
  ],
};
const id: ResourceParam = {
  id: "id",
  name: "ID",
  type: "resource",
  emptyText: "None",
  defaultValue: "PS-42",
  options: [{ id: "PS-42", name: "PS-42", icon: "circle", copyText: "PS-42" }],
};
const dependsOn: ResourceParam = {
  id: "depends-on",
  name: "Depends on",
  type: "resource",
  multiSelect: true,
  emptyText: "None",
  defaultValue: ["PS-1", "PS-2"],
  options: [
    { id: "PS-1", name: "PS-1", icon: "circle", ref: { type: "ticket", id: "PS-1" } },
    { id: "PS-2", name: "PS-2", icon: "circle", ref: { type: "ticket", id: "PS-2" } },
  ],
};
const reviewLinks: ResourceParam = {
  id: "review-links",
  name: "Review links",
  type: "resource",
  multiSelect: true,
  emptyText: "None",
  defaultValue: ["pr-42"],
  options: [{ id: "pr-42", name: "PR #42", icon: "code", href: "https://example.com/pr/42" }],
};
const meta = {
  title: "UI V1/Design system/Patterns/Parameter editor/Resource input",
  component: ParamEditor,
  fullscreen: true,
} satisfies CanvasMeta<typeof ParamEditor>;
export default {
  title: "UI V1/Design system/Patterns/Parameter editor/Resource input",
  fullscreen: true,
};
type Story = CanvasFrame<typeof meta>;
const Demo: Story = {
  id: "components-inputs-param-editor-resource-input--demo",
  render: (props) => (
    <Container padding="md" maxW="sm">
      <ParamEditor {...props} />
    </Container>
  ),
  args: {
    fullWidth: true,
    onChange: () => {},
    onOpenResource: () => {},
    params: [id, status, tags, dependsOn, reviewLinks],
  },
};
const ImmediateMultiSelectChanges: Story = {
  id: "components-inputs-param-editor-resource-input--immediate-multi-select-changes",
  ...Demo,
  args: {
    params: [{ ...tags, defaultValue: [] }],
    onChange: () => {},
  },
};

// Fixed-size properties share a row; growing values own the next line.
const TicketProperties: Story = {
  description:
    "ID, timestamps and status stay inline. Dependencies, blocked reasons and populated review links stack. Empty review links are omitted.",
  render: () => (
    <Container padding="md" maxW="sm">
      {[
        id,
        {
          id: "created",
          name: "Created at",
          type: "date" as const,
          readOnly: true,
          defaultValue: "2026-11-05T10:00:00Z",
        },
        status,
        dependsOn,
        {
          id: "blocked",
          name: "Blocked reason",
          type: "readOnly" as const,
          value: "Waiting for the dependent ticket to finish before continuing.",
        },
        reviewLinks,
      ].map((param) => (
        <ParamEditorRow
          key={param.id}
          param={param}
          fullWidth={param.id === "depends-on" || param.id === "blocked" || param.id === "review-links"}
        />
      ))}
    </Container>
  ),
};
const LongMilestone: Story = {
  description: "The selected milestone and its dropdown stay bounded by the field, including an unbroken name.",
  render: () => (
    <Container padding="md" maxW="xs">
      <ParamEditor
        fullWidth
        params={[
          {
            id: "milestone",
            name: "Milestone",
            type: "resource",
            editable: true,
            defaultValue: "launch",
            options: [
              { id: "launch", name: "Launch milestone with an extremely long name and additional release details" },
              { id: "next", name: "Next" },
            ],
          },
        ]}
      />
    </Container>
  ),
};

const Examples = createCanvasExampleNavigator(meta, {
  Demo,
  ImmediateMultiSelectChanges,
  TicketProperties,
  LongMilestone,
});
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Demo };
