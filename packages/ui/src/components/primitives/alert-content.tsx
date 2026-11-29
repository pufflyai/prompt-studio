import { Box, Link, Stack, Text } from "@chakra-ui/react";
import { Children, cloneElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import { resolveMarkdownUrl } from "../rich-text/shared/markdown-url";

// An apostrophe can be part of a URL, except at a quoted boundary before surrounding prose.
const webUrl = /(?<![\w+:/.-])https?:\/\/(?:[^\s<>"'`“”‘’«»‹›]|'(?![–—…]|[.,:;!?()[\]{}]*(?:\s|$|'https?:\/\/)))+/gi;
const explicitDelimiters = new Map([
  ["<", ">"],
  ['"', '"'],
  ["'", "'"],
  ["`", "`"],
  ["“", "”"],
  ["‘", "’"],
  ["«", "»"],
  ["‹", "›"],
]);
const prosePunctuation = /[.,:;!?]/;
const brackets = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
] as const;

const trimWebUrl = (source: string) => {
  const extraClosers = new Map<string, number>(
    brackets.map(([open, close]) => [close, source.split(close).length - source.split(open).length]),
  );
  let end = source.length;
  while (end > 0) {
    const last = source[end - 1];
    const extra = extraClosers.get(last) ?? 0;
    if (!prosePunctuation.test(last) && extra <= 0) break;
    if (extra > 0) extraClosers.set(last, extra - 1);
    end--;
  }
  return source.slice(0, end);
};

const linkifyText = (text: string) => {
  const content: ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(webUrl)) {
    const source = match[0];
    const closingDelimiter = explicitDelimiters.get(text[match.index - 1]);
    const isDelimited = closingDelimiter && text[match.index + source.length] === closingDelimiter;
    const candidate = isDelimited ? source : trimWebUrl(source);
    // The URL can contain apostrophes, including inside a single-quoted span.
    const url = closingDelimiter === "'" && candidate.endsWith("'") ? candidate.slice(0, -1) : candidate;
    const href = resolveMarkdownUrl(url, "link");
    if (!href) continue;
    content.push(
      text.slice(offset, match.index),
      <Link key={match.index} href={href} target="_blank" rel="noopener noreferrer" data-alert-link="">
        {url}
      </Link>,
    );
    offset = match.index + url.length;
  }
  if (offset === 0) return text;
  content.push(text.slice(offset));
  return content;
};

type TextContainerProps = {
  children?: ReactNode;
  as?: ReactElement["type"];
  asChild?: boolean;
  onClick?: unknown;
  role?: string;
};

const textTags = new Set<ReactElement["type"]>(["div", "p", "span", "pre", "strong", "em", "ul", "ol", "li"]);
const textContainers = new Set<ReactElement["type"]>([Fragment, Box, Stack, Text, ...textTags]);

// Keep caller-provided links and controls intact. Traverse the text wrappers used by alert descriptions.
export const linkifyAlertContent = (content: ReactNode): ReactNode =>
  Children.map(content, (child) => {
    if (typeof child === "string") return linkifyText(child);
    if (!isValidElement<TextContainerProps>(child) || !textContainers.has(child.type)) return child;
    const { as, asChild, onClick, role } = child.props;
    if (asChild || onClick || role === "button" || role === "link" || (as && !textTags.has(as))) return child;
    return cloneElement(child, undefined, linkifyAlertContent(child.props.children));
  });
