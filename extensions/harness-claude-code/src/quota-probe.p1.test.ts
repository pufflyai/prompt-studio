import { expect, test } from "bun:test";
import { readClaudeUsage } from "./quota-probe";

test("Claude can return quotas after a slow CLI startup", async () => {
  const slowCli = `
    await Bun.sleep(5_100);
    for await (const line of console) {
      const { request_id, request } = JSON.parse(line);
      const response = request.subtype === "initialize" ? {} : { rate_limits: { five_hour: { utilization: 25 } } };
      console.log(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id, response } }));
    }
  `;
  const result = await readClaudeUsage(undefined, [process.execPath, "-e", slowCli, "--"]);
  expect(result.rate_limits).toEqual({ five_hour: { utilization: 25 } });
}, 10_000);
