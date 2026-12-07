import { Textarea } from "@ui-sdk/react/textarea";
import type { CodeEditorProps, DataTableProps } from "../types/rich-text-components";
import "../../theme/markdown-editor-presentation.css";

const formatValue = (value: unknown) => {
  if (value === null || value === undefined) return "-";
  if (typeof value === "string") return value.length ? value : "-";
  if (typeof value === "number" || typeof value === "boolean") return String(value).toUpperCase();
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
};

export const DefaultRichTextCodeEditor = (props: CodeEditorProps) => {
  const { defaultCode = "", isEditable = false, showLineNumbers = false, disableScroll = false } = props;

  if (isEditable) return <Textarea defaultValue={defaultCode} className="pstdio-markdown-code-input" />;

  const lines = showLineNumbers ? defaultCode.split("\n") : [defaultCode];
  const block = (
    <pre className="pstdio-markdown-code" data-no-scroll={disableScroll || undefined}>
      {showLineNumbers ? (
        <code className="pstdio-markdown-code-lines">
          {lines.map((line, index) => (
            <span key={`${index}-${line}`} style={{ display: "contents" }}>
              <span className="pstdio-markdown-code-line-number">{index + 1}</span>
              <span>{line.length ? line : " "}</span>
            </span>
          ))}
        </code>
      ) : (
        <code>{defaultCode}</code>
      )}
    </pre>
  );
  return disableScroll ? block : <div className="pstdio-markdown-embedded-scroll">{block}</div>;
};

export const DefaultRichTextDataTable = (props: DataTableProps) => {
  const { data, fullWidth = false, noBorder = false, hiddenColumns = [] } = props;
  if (!data.length)
    return (
      <p className="pstdio-markdown-empty-table" data-no-border={noBorder || undefined}>
        No data
      </p>
    );

  const hiddenSet = new Set(hiddenColumns);
  const columns = Object.keys(data[0] ?? {}).filter((key) => !hiddenSet.has(key));

  return (
    <div className="pstdio-markdown-embedded-scroll">
      <table
        className="pstdio-markdown-embedded-table"
        data-full-width={fullWidth || undefined}
        data-no-border={noBorder || undefined}
      >
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, rowIndex) => (
            <tr key={`${rowIndex}-${columns.join("-")}`}>
              {columns.map((column) => (
                <td key={`${rowIndex}-${column}`}>{formatValue(row[column])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
