import { Box, ColorPicker, type ColorPickerValueChangeDetails, parseColor } from "@chakra-ui/react";
import { type FocusEvent as ReactFocusEvent, useEffect, useRef, useState } from "react";
import { useUiScope } from "@/utils/ui-scope";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";

interface ColorInputProps {
  id: string;
  defaultValue: string;
  name: string;
  onChange: (id: string, value: string) => void;
  description: string;
  readOnly?: boolean;
  hideLabel?: boolean;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const ColorInput = (props: ColorInputProps) => {
  const surfaceActive = useUiScope()?.active ?? true;
  const activeRef = useRef(surfaceActive);
  activeRef.current = surfaceActive;
  const {
    id,
    defaultValue,
    name,
    onChange,
    description,
    readOnly,
    hideLabel = false,
    fullWidth = false,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleChange = (nextColor: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onChange(id, nextColor), 540);
  };

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  useEffect(() => {
    if (!open) return;

    const isInsidePicker = (target: EventTarget | null) => {
      const node = target as Node;
      return rootRef.current?.contains(node) || contentRef.current?.contains(node);
    };

    if (!surfaceActive) return;
    const handleOutsideInteraction = (event: FocusEvent | PointerEvent) => {
      if (isInsidePicker(event.target)) return;

      setOpen(false);
    };

    document.addEventListener("focusin", handleOutsideInteraction, true);
    document.addEventListener("pointerdown", handleOutsideInteraction, true);
    document.addEventListener("click", handleOutsideInteraction, true);

    return () => {
      document.removeEventListener("focusin", handleOutsideInteraction, true);
      document.removeEventListener("pointerdown", handleOutsideInteraction, true);
      document.removeEventListener("click", handleOutsideInteraction, true);
    };
  }, [open, surfaceActive]);

  const handleChange = (newColor: string) => {
    setValue(newColor);
    scheduleChange(newColor);
  };

  const handleBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const root = event.currentTarget;

    setTimeout(() => {
      if (activeRef.current && !root.contains(root.ownerDocument.activeElement)) setOpen(false);
    });
  };

  if (readOnly) {
    const valueElement = (
      <ParamEditorReadOnlyValue>
        <div className="pstdio-flex" style={{ alignItems: "center", gap: "var(--pstdio-space-md)" }}>
          <Box boxSize="0.75rem" borderRadius="xs" bg={value} />
          <span>{value}</span>
        </div>
      </ParamEditorReadOnlyValue>
    );

    if (fullWidth) {
      return (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          {valueElement}
        </div>
      );
    }

    return (
      <div>
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            minHeight: "2rem",
            gap: "var(--pstdio-space-md)",
          }}
        >
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {valueElement}
        </div>
      </div>
    );
  }

  const rootProps = {
    value: parseColor(value),
    open: surfaceActive && open,
    onOpenChange: (details: { open: boolean }) => {
      if (surfaceActive) setOpen(details.open);
    },
    onFocusOutside: () => {
      if (surfaceActive) setOpen(false);
    },
    onInteractOutside: () => {
      if (surfaceActive) setOpen(false);
    },
    onBlur: handleBlur,
    onValueChange: (details: ColorPickerValueChangeDetails) => handleChange(details.value.toString("hex")),
    disabled: readOnly,
  };

  const picker = (
    <ColorPicker.Root ref={rootRef} {...rootProps} size={size} width={fullWidth ? "100%" : "8.75rem"} maxW="100%">
      <ColorPicker.HiddenInput />
      <ColorPicker.Label srOnly>{name}</ColorPicker.Label>
      <ColorPicker.Control>
        <ColorPicker.Input readOnly={readOnly} onFocus={() => setOpen(false)} />
        <ColorPicker.Trigger />
      </ColorPicker.Control>
      <ColorPicker.Positioner>
        <ColorPicker.Content ref={contentRef} onBlur={handleBlur}>
          <ColorPicker.Area />
          <ColorPicker.Sliders />
          <ColorPicker.SwatchGroup>
            <ColorPicker.SwatchTrigger value={value}>
              <ColorPicker.Swatch value={value} />
            </ColorPicker.SwatchTrigger>
          </ColorPicker.SwatchGroup>
        </ColorPicker.Content>
      </ColorPicker.Positioner>
    </ColorPicker.Root>
  );

  return (
    <div>
      {fullWidth ? (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          {picker}
        </div>
      ) : (
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            minHeight: "2rem",
            gap: "var(--pstdio-space-md)",
          }}
        >
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {picker}
        </div>
      )}
    </div>
  );
};
