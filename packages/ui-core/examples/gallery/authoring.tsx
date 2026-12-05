/** @jsxImportSource @emotion/react */
import {
  AnchorGrid,
  type AnchorPosition,
  Button,
  Field,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@pstdio/ui-core/components";
import { Bug, Check, Circle, CircleCheck, Clock, Eye, Github, type LucideIcon, Sparkles } from "lucide-react";
import { useState } from "react";
import { Choice, ChoiceItems, ColorExample, NotesField, NumericExample, SliderExample, TextField } from "./fields";
import { Badge, muted, row, Sample, stack, well } from "./layout";

const statusIcons = { "In progress": Clock, "To do": Circle, Done: CircleCheck };
const resourceIcons = { Feature: Sparkles, Bug, Review: Eye };

const MultiChoice = ({
  label,
  values,
  initial,
  icons,
}: {
  label: string;
  values: string[];
  initial: string[];
  icons?: Readonly<Record<string, LucideIcon>>;
}) => (
  <Select multiple defaultValue={initial}>
    <div css={stack}>
      <SelectLabel>{label}</SelectLabel>
      <SelectTrigger>
        <SelectValue placeholder="Choose options" />
      </SelectTrigger>
    </div>
    <SelectContent>
      <ChoiceItems values={values} icons={icons} />
    </SelectContent>
  </Select>
);

const ParameterEditor = () => (
  <Sample title="Parameter editor" wide>
    <Choice label="Model" values={["Balanced", "Fast", "Deep"]} />
    <MultiChoice
      label="Output channels"
      values={["Chat", "Summary", "Artifact", "Timeline"]}
      initial={["Chat", "Summary"]}
    />
    <NumericExample label="Temperature" initial={0.4} max={1} step={0.1} />
    <NotesField label="Instructions" initial="Summarize the selected workspace changes." />
    <Field>
      <FieldLabel>Release date</FieldLabel>
      <Input type="date" defaultValue="2026-07-01" />
    </Field>
    <ColorExample label="Accent color" />
    <Choice label="Review state" values={["Review", "Draft", "Approved"]} />
    <TextField label="Seed" initial="release-07" />
  </Sample>
);

const ControlAuthoring = () => {
  const [anchor, setAnchor] = useState<AnchorPosition>("center");
  return (
    <Sample title="Control authoring" wide>
      <AnchorGrid value={anchor} onValueChange={setAnchor} />
      <div css={row}>
        <NumericExample label="X offset" initial={0} min={-100} />
        <NumericExample label="Y offset" initial={0} min={-100} />
      </div>
      <SliderExample label="Opacity" initial={72} />
      <SliderExample label="Trim range" initial={[12, 84]} />
      <SegmentedControl aria-label="Quality" defaultValue="balanced">
        <SegmentedControlIndicator />
        <SegmentedControlItem value="draft">Draft</SegmentedControlItem>
        <SegmentedControlItem value="balanced">Balanced</SegmentedControlItem>
        <SegmentedControlItem value="detailed">Detailed</SegmentedControlItem>
      </SegmentedControl>
      <ColorExample label="Tint" />
      <Choice label="Status resource" values={Object.keys(statusIcons)} icons={statusIcons} />
      <MultiChoice
        label="Label resources"
        values={Object.keys(resourceIcons)}
        initial={["Feature"]}
        icons={resourceIcons}
      />
    </Sample>
  );
};

const Integration = () => {
  const [active, setActive] = useState(false);
  return (
    <Sample title="Integration card">
      <article css={[well, { display: "flex", flexWrap: "wrap", alignItems: "flex-start" }]}>
        <Github size="var(--pstdio-control-height-compact)" css={muted} aria-hidden="true" />
        <div css={{ display: "grid", gap: "var(--ui-spacing)", flex: "1 1 var(--pstdio-card-basis)" }}>
          <div css={row}>
            <strong>GitHub</strong>
            <Badge tone="outline">github</Badge>
            <Badge tone="outline">v1.2.0</Badge>
          </div>
          <p css={muted}>Link repositories and track code changes.</p>
        </div>
        <Button aria-pressed={active} className="pstdio-action-compact" onClick={() => setActive(!active)}>
          {active && <Check aria-hidden="true" css={{ color: "var(--pstdio-fg-success)" }} />}
          {active ? "Active" : "Connect"}
        </Button>
      </article>
    </Sample>
  );
};

export const Authoring = () => (
  <>
    <ParameterEditor />
    <ControlAuthoring />
    <Integration />
  </>
);
