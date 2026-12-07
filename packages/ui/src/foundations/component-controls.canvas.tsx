import { Button, Field, Input, NumberInput, Text, Textarea } from "@chakra-ui/react";
import { useState } from "react";
import { Checkbox, Radio, RadioGroup, SegmentedControl, Slider, Switch } from "@/components/primitives";

export default { title: "UI V1/Design system/Foundations/Control states" };

export const ButtonStates = () => (
  <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-2xl)" }}>
    <Text textStyle="heading/M">Buttons &amp; actions</Text>
    {(["primary", "outline", "ghost", "destructive", "destructive-ghost", "subtle"] as const).map((variant) => (
      <div className="pstdio-stack" key={variant} style={{ gap: "var(--pstdio-space-md)" }}>
        <Text textStyle="mono/XS">{variant}</Text>
        <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
          <Button variant={variant}>Button</Button>
          <Button variant={variant} disabled>
            Disabled
          </Button>
          <Button variant={variant} loading>
            Loading
          </Button>
        </div>
      </div>
    ))}
    <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-md)", alignItems: "center", flexWrap: "wrap" }}>
      {(["2xs", "xs", "sm", "md", "lg", "2xl"] as const).map((size) => (
        <Button key={size} size={size}>
          {size}
        </Button>
      ))}
    </div>
  </div>
);

export const FieldStates = () => (
  <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)" }}>
    <Text textStyle="heading/M">Inputs</Text>
    <Field.Root>
      <Field.Label>Project name</Field.Label>
      <Input size="sm" defaultValue="Prompt Studio" />
    </Field.Root>
    <Field.Root invalid>
      <Field.Label>Required field</Field.Label>
      <Input size="sm" placeholder="Add a value" />
      <Field.ErrorText>Enter a value to continue.</Field.ErrorText>
    </Field.Root>
    <Input size="sm" readOnly value="Read-only" aria-label="Read-only input" />
    <Input size="sm" disabled value="Disabled" aria-label="Disabled input" />
    <Field.Root>
      <Field.Label>Description</Field.Label>
      <Textarea size="sm" defaultValue="Build tools through conversation." />
    </Field.Root>
    <Field.Root>
      <Field.Label>Count</Field.Label>
      <NumberInput.Root size="sm" defaultValue="50" min={0} max={100}>
        <NumberInput.Input aria-label="Count" />
        <NumberInput.Control>
          <NumberInput.IncrementTrigger />
          <NumberInput.DecrementTrigger />
        </NumberInput.Control>
      </NumberInput.Root>
    </Field.Root>
  </div>
);

export const SelectionStates = () => {
  const [tab, setTab] = useState("board");
  const [value, setValue] = useState([40]);
  return (
    <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)" }}>
      <Text textStyle="heading/M">Selection controls</Text>
      <Checkbox defaultChecked>Enable notifications</Checkbox>
      <Checkbox>Unchecked</Checkbox>
      <Checkbox checked="indeterminate">Mixed selection</Checkbox>
      <Checkbox disabled>Disabled checkbox</Checkbox>
      <Switch defaultChecked>Enabled switch</Switch>
      <Switch>Off switch</Switch>
      <Switch disabled>Disabled switch</Switch>
      <RadioGroup defaultValue="first" aria-label="Example radio group">
        <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-xl)" }}>
          <Radio value="first">First</Radio>
          <Radio value="second">Second</Radio>
          <Radio value="third" disabled>
            Disabled
          </Radio>
        </div>
      </RadioGroup>
      <SegmentedControl
        aria-label="View"
        options={[
          { value: "board", label: "Board" },
          { value: "list", label: "List" },
          { value: "table", label: "Table" },
        ]}
        value={tab}
        onValueChange={setTab}
      />
      <Text textStyle="label/S/medium">Slider · {value[0]}</Text>
      <Slider aria-label={["Example value"]} value={value} onValueChange={(details) => setValue(details.value)} />
    </div>
  );
};
