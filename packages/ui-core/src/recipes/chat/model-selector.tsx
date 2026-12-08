import { Button } from "@ui-sdk/react/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandItemText, CommandList } from "@ui-sdk/react/command";
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport } from "@ui-sdk/react/scroll-area";
import { Check, ChevronDown, ChevronLeft, Search, Terminal } from "lucide-react";
import { type ReactElement, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { SessionChoice, type SessionChoiceOption } from "./session-choice";

export interface ModelOption extends SessionChoiceOption {
  description?: string;
}

export interface ModelSelectorProps {
  harnesses: readonly ModelOption[];
  harness: string;
  models: readonly ModelOption[];
  model: string;
  onHarnessChange?: (harness: string) => void;
  onModelChange: (model: string) => void;
  offersModels?: boolean;
  disabled?: boolean;
  loading?: boolean;
}

const ChoiceContent = ({
  option,
  current,
  children,
}: {
  option: ModelOption;
  current: boolean;
  children?: ReactNode;
}) => (
  <>
    {option.icon && (
      <span className="pstdio-model-icon" aria-hidden="true">
        {option.icon}
      </span>
    )}
    <span className="pstdio-model-copy">
      <span className="pstdio-model-name">{children ?? option.label}</span>
      {option.description && <span className="pstdio-model-detail">{option.description}</span>}
    </span>
    <span className="pstdio-model-mark" aria-hidden="true">
      {current && <Check />}
    </span>
  </>
);

const PickerScroll = ({ children, viewport }: { children: ReactNode; viewport?: ReactElement }) => (
  <ScrollArea className="pstdio-model-scroll">
    <ScrollAreaViewport className="pstdio-model-viewport" render={viewport}>
      {children}
    </ScrollAreaViewport>
    <ScrollAreaScrollbar>
      <ScrollAreaThumb />
    </ScrollAreaScrollbar>
  </ScrollArea>
);

const ChoiceList = ({
  label,
  choices,
  value,
  listRef,
  onChoose,
}: {
  label: string;
  choices: readonly ModelOption[];
  value: string;
  listRef: RefObject<HTMLDivElement | null>;
  onChoose: (choice: string | null) => void;
}) => (
  <PickerScroll
    viewport={
      <Listbox
        ref={listRef}
        className="pstdio-model-list"
        render={(props) => <div {...props} data-slot="scroll-area-viewport" />}
        aria-label={label}
        activation="manual"
        deselectable
        value={choices.some((choice) => choice.value === value) ? value : null}
        items={[...choices]}
        onValueChange={onChoose}
      />
    }
  >
    {choices.map((choice) => (
      <ListboxItem
        key={choice.value}
        value={choice.value}
        label={choice.label}
        disabled={choice.disabled}
        aria-label={choice.label}
        aria-description={choice.description}
        title={choice.label}
      >
        <ChoiceContent option={choice} current={choice.value === value} />
      </ListboxItem>
    ))}
  </PickerScroll>
);

const SearchableModels = ({
  models,
  model,
  searchRef,
  onChoose,
}: {
  models: readonly ModelOption[];
  model: string;
  searchRef: RefObject<HTMLInputElement | null>;
  onChoose: (value: string) => void;
}) => (
  <Command className="pstdio-model-command" filter="contains" autoHighlight>
    <div className="pstdio-model-search">
      <Search aria-hidden="true" />
      <CommandInput ref={searchRef} aria-label="Search models" placeholder="Search models…" />
    </div>
    <PickerScroll>
      <CommandList aria-label="Models">
        {models.map((option) => {
          const current = option.value === model;
          return (
            <CommandItem
              key={option.value}
              value={option.value}
              label={option.label}
              keywords={[option.value, option.description ?? ""]}
              disabled={option.disabled}
              aria-label={option.label}
              aria-description={
                [current && "Current model", option.description].filter(Boolean).join(". ") || undefined
              }
              title={option.label}
              onSelect={() => onChoose(option.value)}
            >
              <ChoiceContent option={option} current={current}>
                <CommandItemText />
              </ChoiceContent>
            </CommandItem>
          );
        })}
      </CommandList>
      <CommandEmpty className="pstdio-model-status">No matching models</CommandEmpty>
    </PickerScroll>
  </Command>
);

const ModelResults = ({
  models,
  model,
  loading,
  searchable,
  searchRef,
  listRef,
  onChoose,
}: {
  models: readonly ModelOption[];
  model: string;
  loading?: boolean;
  searchable: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  listRef: RefObject<HTMLDivElement | null>;
  onChoose: (choice: string | null) => void;
}) => {
  if (loading)
    return (
      <p className="pstdio-model-status" role="status">
        Loading models…
      </p>
    );
  if (!models.length)
    return (
      <p className="pstdio-model-status" role="status">
        No models available
      </p>
    );
  if (searchable) return <SearchableModels models={models} model={model} searchRef={searchRef} onChoose={onChoose} />;
  return <ChoiceList label="Models" choices={models} value={model} listRef={listRef} onChoose={onChoose} />;
};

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
  const [showHarnesses, setShowHarnesses] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const harnessList = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  const activeHarness = harnesses.find((option) => option.value === harness);
  const selectedModel = models.find((option) => option.value === model);
  const switchable = Boolean(onHarnessChange && harnesses.length > 1);
  const showingHarnesses = showHarnesses && switchable;
  const searchable = !loading && models.length > 5;
  const listVisible = !loading && models.length > 0 && !searchable;
  const sortedModels = models.toSorted((a, b) => Number(b.value === model) - Number(a.value === model));
  const harnessLabel = activeHarness?.label ?? "Choose harness";
  const modelLabel = selectedModel?.label ?? (loading ? "Loading models…" : "Select model");
  const harnessIcon = activeHarness?.icon ?? <Terminal aria-hidden="true" />;

  useLayoutEffect(() => {
    if (!open) return;
    if (disabled || !offersModels) {
      setOpen(false);
      setShowHarnesses(false);
      return;
    }
    const searchTarget = searchable ? search.current : null;
    const modelTarget = listVisible ? list.current : searchTarget;
    const target = showingHarnesses ? harnessList.current : modelTarget;
    (target ?? header.current ?? popup.current)?.focus();
  }, [open, disabled, offersModels, showingHarnesses, listVisible, searchable]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setShowHarnesses(false);
  };

  const chooseModel = (next: string | null) => {
    if (next !== null && next !== model) onModelChange(next);
    changeOpen(false);
  };

  if (!offersModels)
    return (
      <SessionChoice
        label="Harness"
        value={harness}
        options={harnesses}
        disabled={disabled || !onHarnessChange}
        onChange={(choice) => onHarnessChange?.(choice)}
      />
    );

  const providerContent = (
    <>
      <span className="pstdio-model-icon" aria-hidden="true">
        {showingHarnesses ? <ChevronLeft /> : harnessIcon}
      </span>
      <span className="pstdio-model-name">{showingHarnesses ? "Back to models" : harnessLabel}</span>
      {!showingHarnesses && switchable && <ChevronDown className="pstdio-model-chevron" aria-hidden="true" />}
    </>
  );

  return (
    <Popover open={open && !disabled} onOpenChange={changeOpen}>
      <PopoverTrigger
        type="button"
        className="pstdio-action-quiet pstdio-model-trigger"
        aria-label={`Model: ${modelLabel}`}
        title={modelLabel}
        disabled={disabled}
      >
        <span className="pstdio-model-icon" aria-hidden="true">
          {harnessIcon}
        </span>
        <span className="pstdio-model-name">{modelLabel}</span>
        <ChevronDown className="pstdio-model-chevron" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        ref={popup}
        tabIndex={-1}
        aria-label="Choose model"
        className="pstdio-model-popup"
        side="top"
        align="start"
        initialFocus={() => search.current ?? list.current ?? header.current ?? popup.current}
      >
        {switchable ? (
          <Button
            ref={header}
            type="button"
            data-variant="ghost"
            className="pstdio-model-provider"
            aria-label={showingHarnesses ? "Back to models" : `Change harness: ${harnessLabel}`}
            onClick={() => setShowHarnesses((current) => !current)}
          >
            {providerContent}
          </Button>
        ) : (
          <div className="pstdio-model-provider">{providerContent}</div>
        )}
        {showingHarnesses ? (
          <ChoiceList
            label="Harnesses"
            choices={harnesses}
            value={harness}
            listRef={harnessList}
            onChoose={(next) => {
              if (next !== null && next !== harness) onHarnessChange?.(next);
              setShowHarnesses(false);
            }}
          />
        ) : (
          <ModelResults
            models={sortedModels}
            model={model}
            loading={loading}
            searchable={searchable}
            listRef={list}
            searchRef={search}
            onChoose={chooseModel}
          />
        )}
      </PopoverContent>
    </Popover>
  );
};
