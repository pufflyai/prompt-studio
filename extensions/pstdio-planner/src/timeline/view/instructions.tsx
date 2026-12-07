// Render readable action Markdown and safe links without loading the full rich-text editor.
import { useContext } from "react";
import Markdown from "react-markdown";
import { InstructionNavigation } from "./instruction-navigation";
import "./planner-timeline.css";

export function Instructions(props: { text: string }) {
  const { text } = props;
  const resolve = useContext(InstructionNavigation);
  return (
    <div className="planner-instructions">
      <Markdown
        components={{
          a: ({ href, children }) => {
            const open = href && resolve?.(href);
            if (open) {
              return (
                <button type="button" onClick={open} title="Open ticket with attachment">
                  {children}
                </button>
              );
            }
            if (href && !/^[a-z]+:|^\/\//i.test(href)) {
              return <span>{children}</span>;
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
