/** @jsxImportSource @emotion/react */
import { Button, Textarea } from "@pstdio/ui-core/components";
import {
  createResourceReferenceBehavior,
  createSlashCommandBehavior,
  type RichTextBehavior,
  RichTextEditor,
  slashCommandBehavior,
} from "@pstdio/ui-core/rich-text";
import { MarkdownView } from "@pstdio/ui-core/rich-text-view";
import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { row, stack } from "./layout";

const exampleMarkdown = `# Release notes

The **preview** is ready. Select text to format it or ask an agent. Start a paragraph with / to insert a code block or divider, or type @ to reference a resource.

- [x] Verify theme contrast
- [ ] Review keyboard interactions
`;
export const MarkdownExample = () => <MarkdownView text={exampleMarkdown} />;

const codeOnlySlashCommands = createSlashCommandBehavior({ divider: false });

const docs = "https://github.com/pufflyai/prompt-studio/blob/main/documentation";
const resources = [
  { label: "Design guidance", href: `${docs}/guidance/0002-design.md` },
  { label: "Testing and validation", href: `${docs}/guidance/0005-testing.md` },
  { label: "Requirement book", href: `${docs}/requirement-book/README.md` },
];
const references = createResourceReferenceBehavior((query) =>
  resources.filter((resource) => resource.label.toLowerCase().includes(query.toLowerCase())),
);

function AgentDraft({ excerpt, close }: { excerpt: string; close: () => void }) {
  const [question, setQuestion] = useState("");
  const [sent, setSent] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <section aria-label="Ask agent" css={stack}>
      <strong>{sent ? "Preview message" : "Ask agent"}</strong>
      <blockquote
        css={{
          margin: 0,
          borderInlineStart: "2px solid var(--ui-border)",
          paddingInlineStart: "var(--pstdio-space-md)",
          whiteSpace: "pre-wrap",
        }}
      >
        {excerpt}
      </blockquote>
      {sent ? (
        <p>{question}</p>
      ) : (
        <Textarea
          ref={input}
          aria-label="Question for agent"
          placeholder="Ask about this selection…"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
      )}
      <div css={row}>
        {!sent && (
          <Button disabled={!question.trim()} onClick={() => setSent(true)}>
            Send in preview
          </Button>
        )}
        <Button onClick={close}>{sent ? "Close" : "Cancel"}</Button>
      </div>
    </section>
  );
}

interface ExampleProps {
  focusOutline: boolean;
  dividerAction: boolean;
  askAgent: boolean;
  slashCommands: boolean;
  resourceReferences: boolean;
}

export function RichTextExample({
  focusOutline,
  dividerAction,
  askAgent,
  slashCommands,
  resourceReferences,
}: ExampleProps) {
  const [value, setValue] = useState(exampleMarkdown);
  const [draft, setDraft] = useState<{ excerpt: string; id: number } | null>(null);
  const behaviors: RichTextBehavior[] = [];
  if (askAgent)
    behaviors.push({
      id: "ask-agent",
      selectionAction: {
        label: "Ask agent",
        icon: <Sparkles />,
        onSelect: (excerpt) => setDraft((previous) => ({ excerpt, id: (previous?.id ?? 0) + 1 })),
      },
    });
  if (slashCommands) behaviors.push(dividerAction ? slashCommandBehavior : codeOnlySlashCommands);
  if (resourceReferences) behaviors.push(references);
  return (
    <>
      <RichTextEditor
        focusOutline={focusOutline}
        label="Release notes"
        value={value}
        onChange={setValue}
        behaviors={behaviors}
      />
      {askAgent && draft && <AgentDraft key={draft.id} excerpt={draft.excerpt} close={() => setDraft(null)} />}
    </>
  );
}
