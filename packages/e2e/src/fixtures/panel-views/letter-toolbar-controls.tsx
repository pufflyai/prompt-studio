import "./letter-fixture.css";

export const LetterToolbarControls = (props: {
  search: string;
  onSearchChange(value: string): void;
  resource: string;
  result: string;
  onReadContext(): void;
}) => (
  <div className="letter-fixture-toolbar">
    <input
      aria-label="Letter search"
      placeholder="Search letters…"
      value={props.search}
      onChange={(event) => props.onSearchChange(event.target.value)}
    />
    <button type="button" aria-label="Read header context" onClick={props.onReadContext}>
      {props.result ? `Context: ${props.result}` : "Check context"}
    </button>
    <output aria-label={`Header for ${props.resource}`}>
      {props.resource === "landing" ? "New letter" : `Letter ${props.resource}`}
    </output>
    <output className="letter-fixture-context" aria-label="Header context" aria-live="polite">
      {props.result ? `Command for ${props.result}` : ""}
    </output>
  </div>
);
