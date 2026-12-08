/** @jsxImportSource @emotion/react */
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Check, ChevronDown, Terminal } from "lucide-react";
import { useRef, useState } from "react";
import { row, stack } from "../../components/layout";
import { SearchField } from "../../components/search-field";
import { SessionChoice, type SessionChoiceOption } from "./session-choice";

export interface ModelOption extends SessionChoiceOption {
  description?: string;
}

export interface ModelSelectorProps {
  harnesses: readonly SessionChoiceOption[];
  harness: string;
  models: readonly ModelOption[];
  model: string;
  onHarnessChange?: (harness: string) => void;
  onModelChange: (model: string) => void;
  offersModels?: boolean;
  disabled?: boolean;
  loading?: boolean;
}

export const ModelSelector = ({
  harnesses,
  harness,
  models,
  model,
  onHarnessChange,
  onModelChange,
  offersModels = true,
  disabled,
  loading,
}: ModelSelectorProps) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const activeHarness = harnesses.find((option) => option.value === harness);
  const selected = models.find((option) => option.value === model);
  const searchable = models.length > 5;
  const normalized = searchable ? query.trim().toLowerCase() : "";
  const matches = models.filter(({ label, value, description }) =>
    [label, value, description].some((text) => text?.toLowerCase().includes(normalized)),
  );
  const items = matches.toSorted((a, b) => Number(b.value === model) - Number(a.value === model));
  const chooseHarness = (value: string) => {
    setQuery("");
    onHarnessChange?.(value);
  };
  if (!offersModels)
    return (
      <SessionChoice
        label="Harness"
        value={harness}
        options={harnesses}
        disabled={disabled || !onHarnessChange}
        onChange={chooseHarness}
      />
    );
  return (
    <Popover
      open={open && !disabled}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        type="button"
        className="pstdio-action-quiet"
        aria-label={`Model: ${selected?.label ?? "Select model"}`}
        disabled={disabled}
      >
        {activeHarness?.icon ?? <Terminal aria-hidden="true" />}
        {selected?.label ?? "Select model"}
        <ChevronDown aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        initialFocus={() => input.current ?? list.current}
        css={[stack, { inlineSize: "16.25rem", gap: "var(--pstdio-space-xs)", padding: "var(--pstdio-space-xs)" }]}
      >
        <div css={[row, { justifyContent: "space-between", paddingInline: "var(--pstdio-space-xs)" }]}>
          <span css={{ color: "var(--ui-muted-foreground)", fontSize: "var(--pstdio-font-caption)" }}>Harness</span>
          <SessionChoice
            label="Harness"
            value={harness}
            options={harnesses}
            disabled={!onHarnessChange || harnesses.length < 2}
            onChange={chooseHarness}
          />
        </div>
        {searchable && (
          <SearchField
            label="Search models"
            value={query}
            inputRef={input}
            onChange={setQuery}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" || !list.current) return;
              event.preventDefault();
              list.current.focus();
            }}
          />
        )}
        {loading && <span role="status">Loading models…</span>}
        {!loading && items.length === 0 && (
          <span role="status">{searchable ? "No matching models" : "No models available"}</span>
        )}
        {!loading && items.length > 0 && (
          <Listbox
            ref={list}
            aria-label="Models"
            activation="manual"
            deselectable
            value={selected?.value ?? null}
            items={items}
            onValueChange={(value) => {
              if (value !== null) onModelChange(value);
              setQuery("");
              setOpen(false);
            }}
            css={{ maxBlockSize: "15rem", overflowY: "auto", padding: 0, border: 0, background: "transparent" }}
          >
            {items.map((item) => (
              <ListboxItem
                key={item.value}
                value={item.value}
                label={item.label}
                disabled={item.disabled}
                css={{ blockSize: "auto", minBlockSize: "var(--pstdio-control-height)" }}
              >
                {item.icon}
                <span css={[stack, { minInlineSize: 0, flex: 1 }]}>
                  {item.label}
                  {item.description && (
                    <span css={{ color: "var(--ui-muted-foreground)", fontSize: "var(--pstdio-font-caption)" }}>
                      {item.description}
                    </span>
                  )}
                </span>
                {item.value === model && <Check aria-hidden="true" />}
              </ListboxItem>
            ))}
          </Listbox>
        )}
      </PopoverContent>
    </Popover>
  );
};
