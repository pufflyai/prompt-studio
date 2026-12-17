import { generateEditorStateFromString } from "../../rich-text";

interface PromptPart {
  type: string;
  text?: string;
  name?: string;
}

// Keep the local draft textual. Only restore explicitly selected skills, never identical typed prose.
export const skillOffsets = (state: string) => {
  const offsets: number[] = [];
  if (!state.includes('"type":"skill"')) return offsets;
  let offset = 0;
  for (const paragraph of JSON.parse(state).root.children) {
    for (const part of (paragraph.children ?? []) as PromptPart[]) {
      if (part.type === "skill") offsets.push(offset);
      offset += part.type === "linebreak" ? 1 : (part.text?.length ?? 0);
    }
    offset++;
  }
  return offsets;
};

export const createSerializedPromptState = (input = "", offsets?: number[]) => {
  const state = generateEditorStateFromString(input);
  if (!offsets?.length) return JSON.stringify(state);
  const selected = new Set(offsets);
  let start = 0;
  for (const paragraph of state.root.children) {
    const node = paragraph.children[0];
    const line: string = node?.text ?? "";
    const parts = [];
    let cursor = 0;
    for (const match of line.matchAll(/Use the ([a-z0-9][a-z0-9_-]*) skill/g)) {
      if (!selected.has(start + match.index)) continue;
      if (cursor < match.index) parts.push({ ...node, text: line.slice(cursor, match.index) });
      parts.push({ type: "skill", version: 1, name: match[1], text: match[0] });
      cursor = match.index + match[0].length;
    }
    if (cursor < line.length) parts.push({ ...node, text: line.slice(cursor) });
    paragraph.children = parts;
    start += line.length + 1;
  }
  return JSON.stringify(state);
};
