const lowSurrogate = (value: string, index: number) => {
  const unit = value.charCodeAt(index);
  return unit >= 0xdc00 && unit <= 0xdfff;
};

// Describe each change by a single enclosing span. This deliberately rejects
// edits inside a gap between changes, where the intended ordering is unknown.
const change = (base: string, next: string) => {
  let start = 0;
  while (start < base.length && base[start] === next[start]) start++;
  if (start > 0 && lowSurrogate(base, start)) start--;
  let end = base.length;
  let nextEnd = next.length;
  while (end > start && nextEnd > start && base[end - 1] === next[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  if (lowSurrogate(base, end)) {
    end++;
    nextEnd++;
  }
  return { start, end, text: next.slice(start, nextEnd) };
};

export const outsideTextEdits = (base: string, local: string, outside: string) => {
  if (base === local || base === outside) return;
  const a = change(base, local);
  const b = change(base, outside);
  if (a.end >= b.start && b.end >= a.start) return;
  const index = b.start + (a.end < b.start ? local.length - base.length : 0);
  const count = b.end - b.start;
  return [
    ...(count ? [{ kind: "text.delete" as const, index, count }] : []),
    ...(b.text ? [{ kind: "text.insert" as const, index, text: b.text }] : []),
  ];
};
