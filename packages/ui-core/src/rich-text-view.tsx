/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { createContext, type ReactNode, useContext } from "react";
import { parseMarkdown, safeLink } from "./recipes/rich-text/markdown";

const tableStyle = css({
  borderCollapse: "collapse",
  width: "100%",
  textAlign: "start",
  "& th, & td": {
    padding: "var(--ui-spacing) var(--pstdio-space-md)",
    borderBlockEnd: "var(--pstdio-border-width) solid var(--ui-border)",
    textAlign: "start",
  },
});

type Node = ReturnType<typeof parseMarkdown>["children"][number];
type MarkdownDefinition = Extract<Node, { type: "definition" }>;
const References = createContext<ReadonlyMap<string, MarkdownDefinition>>(new Map());

const markdownLink = (url: string | undefined, children: ReactNode) =>
  url && safeLink(url) ? (
    <a href={url} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : (
    children
  );

const markdownImage = (url: string | undefined, alt: string) =>
  url && /^https?:\/\//i.test(url) ? <img src={url} alt={alt} loading="lazy" referrerPolicy="no-referrer" /> : alt;

const MarkdownChildren = ({ nodes }: { nodes: Node[] }) => (
  <>
    {nodes.map((node) => (
      <MarkdownNode key={node.position?.start.offset} node={node} />
    ))}
  </>
);

const MarkdownNode = ({ node }: { node: Node }) => {
  const references = useContext(References);
  switch (node.type) {
    case "heading": {
      const Heading = `h${node.depth}` as const;
      return (
        <Heading>
          <MarkdownChildren nodes={node.children} />
        </Heading>
      );
    }
    case "paragraph":
      return (
        <p>
          <MarkdownChildren nodes={node.children} />
        </p>
      );
    case "strong":
      return (
        <strong>
          <MarkdownChildren nodes={node.children} />
        </strong>
      );
    case "emphasis":
      return (
        <em>
          <MarkdownChildren nodes={node.children} />
        </em>
      );
    case "delete":
      return (
        <del>
          <MarkdownChildren nodes={node.children} />
        </del>
      );
    case "text":
      return node.value;
    case "inlineCode":
      return <code>{node.value}</code>;
    case "break":
      return <br />;
    case "thematicBreak":
      return <hr />;
    case "blockquote":
      return (
        <blockquote>
          <MarkdownChildren nodes={node.children} />
        </blockquote>
      );
    case "link":
      return markdownLink(node.url, <MarkdownChildren nodes={node.children} />);
    case "linkReference":
      return markdownLink(references.get(node.identifier)?.url, <MarkdownChildren nodes={node.children} />);
    case "image":
      return markdownImage(node.url, node.alt ?? "");
    case "imageReference":
      return markdownImage(references.get(node.identifier)?.url, node.alt ?? "");
    case "list":
      return node.ordered ? (
        <ol start={node.start ?? undefined}>
          <MarkdownChildren nodes={node.children} />
        </ol>
      ) : (
        <ul>
          <MarkdownChildren nodes={node.children} />
        </ul>
      );
    case "listItem":
      return (
        <li>
          {typeof node.checked === "boolean" && (
            <span role="img" aria-label={node.checked ? "Completed" : "Incomplete"}>
              {node.checked ? "☑ " : "☐ "}
            </span>
          )}
          <MarkdownChildren nodes={node.children} />
        </li>
      );
    case "code":
      return (
        <pre>
          <code>{node.value}</code>
        </pre>
      );
    case "table": {
      const [head, ...rows] = node.children;
      return (
        <table css={tableStyle}>
          <thead>
            <tr>
              {head.children.map((cell) => (
                <th key={cell.position?.start.offset} scope="col">
                  <MarkdownChildren nodes={cell.children} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((entry) => (
              <tr key={entry.position?.start.offset}>
                {entry.children.map((cell) => (
                  <td key={cell.position?.start.offset}>
                    <MarkdownChildren nodes={cell.children} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    default:
      return null;
  }
};

export const MarkdownView = ({ text, definitions }: { text: string; definitions?: string }) => {
  const nodes = parseMarkdown(definitions ? `${text}\n\n${definitions}` : text).children;
  const references = new Map<string, MarkdownDefinition>();
  for (const node of nodes) {
    if (node.type === "definition" && !references.has(node.identifier)) references.set(node.identifier, node);
  }
  return (
    <div
      css={[
        { display: "grid" },
        {
          gap: "var(--pstdio-space-md)",
          overflowWrap: "anywhere",
          "& :is(ul, ol)": { paddingInlineStart: "var(--pstdio-space-inset)", margin: 0 },
          "& :is(pre, blockquote)": {
            margin: 0,
            padding: "var(--pstdio-space-md)",
            background: "var(--ui-muted)",
            borderRadius: "var(--ui-radius)",
          },
          "& pre": { overflowX: "auto" },
          "& :not(pre) > code": {
            background: "var(--ui-muted)",
            paddingInline: "var(--ui-spacing)",
            borderRadius: "var(--ui-radius)",
          },
          "& a": { color: "var(--ui-primary)", textDecoration: "underline" },
          "& img": { maxInlineSize: "100%", blockSize: "auto" },
        },
      ]}
    >
      <References.Provider value={references}>
        <MarkdownChildren nodes={nodes} />
      </References.Provider>
    </div>
  );
};
