import { Button, Text } from "@chakra-ui/react";
import { useRef, useState } from "react";
import { NumberInput } from "./number-input";

export default {
  title: "UI V1/Design system/Patterns/Parameter editor/Number",
  description: "Explore a numeric property's previews, completion, cancellation and retained authored input.",
};

export const Editing = () => {
  const [accepted, setAccepted] = useState(80);
  const [preview, setPreview] = useState(80);
  const [edits, setEdits] = useState(0);
  const [open, setOpen] = useState(true);
  const [mixed, setMixed] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const cancelFails = useRef(false);
  return (
    <div
      className="pstdio-stack"
      style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)", maxWidth: "24rem" }}
    >
      <div className="pstdio-row" style={{ flexWrap: "wrap", gap: "var(--pstdio-space-md)" }}>
        <Button onClick={() => setOpen(!open)}>{open ? "Close control" : "Reopen control"}</Button>
        <Button onClick={() => setMixed(!mixed)}>{mixed ? "One value" : "Mixed selection"}</Button>
        <Button onClick={() => setDisabled(!disabled)}>{disabled ? "Enable control" : "Disable control"}</Button>
        <Button onClick={() => setReadOnly(!readOnly)}>{readOnly ? "Allow editing" : "Read only"}</Button>
        <Button
          onClick={() => {
            cancelFails.current = true;
          }}
        >
          Fail next cancellation
        </Button>
      </div>
      {open && (
        <NumberInput
          id="opacity"
          name="Opacity"
          description="Layer opacity"
          unit="%"
          min={0}
          max={100}
          step={1}
          defaultValue={accepted}
          mixed={mixed}
          disabled={disabled}
          readOnly={readOnly}
          onPreview={setPreview}
          onChange={(_id, value) => {
            setAccepted(value);
            setPreview(value);
            setMixed(false);
            setEdits((count) => count + 1);
          }}
          onCancel={() => {
            if (cancelFails.current) {
              cancelFails.current = false;
              throw new Error("Cancellation unavailable. Press Escape to retry.");
            }
            setPreview(accepted);
          }}
        />
      )}
      <Text as="output" aria-label="Accepted opacity">
        {accepted}
      </Text>
      <Text as="output" aria-label="Preview opacity">
        {preview}
      </Text>
      <Text as="output" aria-label="Completed edits">
        {edits}
      </Text>
    </div>
  );
};
