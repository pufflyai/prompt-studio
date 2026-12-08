/** @jsxImportSource @emotion/react */
import {
  AnchorGrid,
  type AnchorPosition,
  Button,
  CompactNumberField,
  Input,
  ParamEditor,
  ParamEditorColorField,
  ParamEditorDateField,
  ParamEditorField,
  ParamEditorGroup,
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@pstdio/ui-core/components";
import { Bug, Check, Circle, CircleCheck, Clock, Eye, Github, type LucideIcon, Sparkles } from "lucide-react";
import { useState } from "react";
import { Choice, ChoiceItems, ColorExample, NumericExample, SliderExample } from "./fields";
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

const ParameterEditor = () => {
  const [temperature, setTemperature] = useState(0.4);
  const [releaseDate, setReleaseDate] = useState<string | null>("2026-07-01");
  return (
    <Sample title="Parameter editor" wide>
      <ParamEditor>
        <ParamEditorGroup label="Generation">
          <Choice label="Model" values={["Balanced", "Fast", "Deep"]} inline />
          <MultiChoice
            label="Output channels"
            values={["Chat", "Summary", "Artifact", "Timeline"]}
            initial={["Chat", "Summary"]}
          />
          <CompactNumberField
            label="Temperature"
            value={temperature}
            min={0}
            max={1}
            step={0.1}
            onCommit={setTemperature}
          />
          <ParamEditorField label="Instructions" layout="stacked">
            <Textarea defaultValue="Summarize the selected workspace changes." rows={1} placeholder="Write a note…" />
          </ParamEditorField>
        </ParamEditorGroup>
        <ParamEditorGroup label="Publication">
          <ParamEditorDateField label="Release date" value={releaseDate} onValueChange={setReleaseDate} />
          <ParamEditorColorField label="Accent color" defaultValue="#0C8CE9" />
          <Choice label="Review state" values={["Review", "Draft", "Approved"]} inline />
          <ParamEditorField label="Seed" layout="stacked">
            <Input defaultValue="release-07" />
          </ParamEditorField>
        </ParamEditorGroup>
      </ParamEditor>
    </Sample>
  );
};

const ControlAuthoring = () => {
  const [anchor, setAnchor] = useState<AnchorPosition>("center");
  return (
    <Sample title="Control authoring" wide>
      <div css={row}>
        <span>Anchor</span>
        <AnchorGrid value={anchor} onValueChange={setAnchor} />
      </div>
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
