import { expect, test } from "bun:test";
import { activityText } from "./activity-text";

test("Activity shows only the Markdown of a legacy automated report", () => {
  const activity = '**Ready**\nReview "the fix" at [CI](https://example.com).';
  const report = JSON.stringify({ activity, channel: "private" });
  expect(activityText({ text: report }, false)).toBe(report);
  expect(activityText({ text: report }, true)).toBe(activity);
  expect(activityText({ text: `\`\`\`json\n${report}\n\`\`\`` }, true)).toBe(activity);
  expect(activityText({ text: report.slice(0, -4), truncated: true }, true)).toBe(activity);
  expect(activityText({ text: report.slice(0, report.indexOf("the")), truncated: true }, true)).toBe(
    '**Ready**\nReview "',
  );
  expect(activityText({ text: '{"activity":"ready\\u0', truncated: true }, true)).toBe("ready");
});

test("Activity preserves plain Markdown and unrelated JSON", () => {
  for (const text of ["**Ready**", '{"activity":"test","count":1}', '{"example":42}', "{draft}"])
    expect(activityText({ text }, true)).toBe(text);
});

test("A truncated Activity preview can follow a Slack field", () => {
  for (const channel of [null, 'Private "message"']) {
    const text = JSON.stringify({ channel, activity: "**Decision needed**" }).slice(0, -2);
    expect(activityText({ text, truncated: true }, true)).toBe("**Decision needed**");
  }
  const text = '{"channel":"example","count":1';
  expect(activityText({ text, truncated: true }, true)).toBe(text);
});

test("A truncated structured report keeps custom fields after activity", () => {
  const text = '{"activity":"Summary","count":1,"items":[';
  expect(activityText({ text, truncated: true }, true)).toBe(text);
});
