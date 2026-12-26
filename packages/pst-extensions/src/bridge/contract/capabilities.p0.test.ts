import { describe, expect, test } from "bun:test";
import * as contractTypes from "pst-api-contracts/extension-kernel";
import { expectRejection } from "../../test-utils/expect-rejection";
import {
  ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES,
  createHostCapabilityGate,
  validateWebviewCapabilityNames,
  WEBVIEW_DECLARABLE_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITY_VERSION,
  WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES,
} from "./capabilities";

test("native resource action registration requires its explicit capability", async () => {
  let calls = 0;
  const capabilities = {
    "resources.actions.register": async () => {
      calls++;
    },
  };
  const request = {
    method: "resources.actions.register",
    params: { operation: "unregister", registrationId: crypto.randomUUID() },
  };
  await expectRejection(
    createHostCapabilityGate({ capabilities, declaredCapabilities: ["resources.actions"] }).call(request),
  ).toThrow("did not declare");
  await createHostCapabilityGate({ capabilities, declaredCapabilities: ["resources.actions.register"] }).call(request);
  expect(calls).toBe(1);
});

// The contracts package repeats these lists as the public type source. A mismatch
// type-checks fine and only fails at runtime, so assert they stay identical.
describe("capability list sync with pst-api-contracts", () => {
  test("matches the contract package lists", () => {
    expect(WEBVIEW_DECLARABLE_CAPABILITIES).toEqual(contractTypes.WEBVIEW_DECLARABLE_CAPABILITIES);
    expect(WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES).toEqual(contractTypes.WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES);
    expect(ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES).toEqual(contractTypes.ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES);
  });
});

describe("createHostCapabilityGate", () => {
  test("file downloads require their own capability declaration", async () => {
    const calls: unknown[] = [];
    const capabilities = {
      "files.download": async (params: unknown) => {
        calls.push(params);
      },
    };
    const request = { method: "files.download", params: { name: "page.html", data: new Uint8Array([1, 2, 3]) } };
    const denied = createHostCapabilityGate({ capabilities, declaredCapabilities: ["files.upload"] });
    await expectRejection(denied.call(request)).toThrow("Webview did not declare host capability: files.download");
    expect(calls).toEqual([]);
    const allowed = createHostCapabilityGate({ capabilities, declaredCapabilities: ["files.download"] });
    await expect(await allowed.call(request)).toBeUndefined();
    expect(calls).toEqual([request.params]);
  });
  test("allows declared v1 capabilities", async () => {
    const calls: unknown[] = [];
    const gate = createHostCapabilityGate({
      capabilities: {
        "commands.execute": async (params) => {
          calls.push(params);
          return { ok: true };
        },
      },
      declaredCapabilities: [`commands.execute@${WEBVIEW_HOST_CAPABILITY_VERSION}`],
    });

    await expect(await gate.call({ method: "commands.execute", params: { commandId: "lab.hello" } })).toEqual({
      ok: true,
    });
    expect(calls).toEqual([{ commandId: "lab.hello" }]);
    expect(gate.diagnostics).toEqual([]);
  });

  test("rejects retired terminal session declarations", () => {
    expect(validateWebviewCapabilityNames(["terminal.session"])).toMatchObject([{ capability: "terminal.session" }]);
  });

  test("rejects undeclared capability calls", async () => {
    const diagnostics: unknown[] = [];
    const gate = createHostCapabilityGate({
      capabilities: {
        "commands.execute": async () => ({ ok: true }),
      },
      declaredCapabilities: [],
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });

    await expectRejection(gate.call({ method: "commands.execute", params: { commandId: "lab.hello" } })).toThrow(
      "Webview did not declare host capability: commands.execute",
    );
    expect(diagnostics).toMatchObject([
      {
        capability: "commands.execute",
        code: "undeclared_webview_capability",
        severity: "error",
      },
    ]);
  });

  test("allows artifact reads only for declared mounts", async () => {
    const diagnostics: unknown[] = [];
    const gate = createHostCapabilityGate({
      capabilities: {
        "artifacts.read": async (params) => ({ params }),
      },
      declaredCapabilities: ["artifacts.read:runs", `artifacts.read:reports@${WEBVIEW_HOST_CAPABILITY_VERSION}`],
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });

    await expect(
      await gate.call({ method: "artifacts.read", params: { op: "list", mount: "runs", prefix: "a/" } }),
    ).toEqual({ params: { op: "list", mount: "runs", prefix: "a/" } });
    await expect(
      await gate.call({ method: "artifacts.read", params: { op: "readText", mount: "reports", path: "r.json" } }),
    ).toEqual({ params: { op: "readText", mount: "reports", path: "r.json" } });
    expect(gate.diagnostics).toEqual([]);

    // The denial names the exact missing declaration.
    await expectRejection(
      gate.call({ method: "artifacts.read", params: { op: "readText", mount: "secrets", path: "s.txt" } }),
    ).toThrow("Webview did not declare host capability: artifacts.read:secrets");
    expect(diagnostics).toMatchObject([
      {
        capability: "artifacts.read:secrets",
        code: "undeclared_webview_capability",
        severity: "error",
      },
    ]);
  });

  test("rejects artifact reads without a mount param", async () => {
    const gate = createHostCapabilityGate({
      capabilities: {
        "artifacts.read": async () => [],
      },
      declaredCapabilities: ["artifacts.read:runs"],
    });

    await expectRejection(gate.call({ method: "artifacts.read", params: { op: "list" } })).toThrow(
      "Unsupported webview capability: artifacts.read",
    );
  });

  test("rejects bare and misplaced scope declarations", () => {
    expect(validateWebviewCapabilityNames(["artifacts.read"])).toMatchObject([
      { capability: "artifacts.read", code: "unsupported_webview_capability" },
    ]);
    expect(validateWebviewCapabilityNames(["files.list:runs"])).toMatchObject([
      { capability: "files.list:runs", code: "unsupported_webview_capability" },
    ]);
    expect(validateWebviewCapabilityNames(["artifacts.read:runs", "artifacts.read:reports@1"])).toEqual([]);
  });

  test("reports unsupported capability declarations", () => {
    const gate = createHostCapabilityGate({
      capabilities: {
        "commands.execute": async () => ({ ok: true }),
      },
      declaredCapabilities: ["commands.execute@2", "shell.escape", "resource.open"],
    });

    expect(gate.diagnostics).toMatchObject([
      {
        capability: "commands.execute@2",
        code: "unsupported_webview_capability_version",
        severity: "error",
      },
      {
        capability: "shell.escape",
        code: "unsupported_webview_capability",
        severity: "error",
      },
      {
        capability: "resource.open",
        code: "unsupported_webview_capability",
        severity: "error",
      },
    ]);
  });
});

test("clipboard permission validates without a host bridge handler", () => {
  expect(validateWebviewCapabilityNames(["clipboard.write", "clipboard.write@1"])).toEqual([]);
  expect(createHostCapabilityGate({ capabilities: {}, declaredCapabilities: ["clipboard.write"] }).diagnostics).toEqual(
    [],
  );
});

test("webview discovery grants cover only the declared contract", async () => {
  const contractId = "example.owner.contract.search";
  const gate = createHostCapabilityGate({
    capabilities: { "commands.discover": () => [] },
    declaredCapabilities: [`commands.discover:${contractId}`],
  });
  expect(await gate.call({ method: "commands.discover", params: { contractId } })).toEqual([]);
  await expectRejection(
    gate.call({ method: "commands.discover", params: { contractId: `${contractId}.other` } }),
  ).toThrow("Webview did not declare");
  expect(validateWebviewCapabilityNames(["commands.discover"])).toHaveLength(1);
});

test("discovery grants require a qualified contract id", () => {
  expect(validateWebviewCapabilityNames(["commands.discover:acme.my--tool.contract.data.query"])).toEqual([]);
  for (const id of [
    "*",
    "bad",
    "owner.contract.search",
    "acme.tool.contract.",
    "acme.tool.command.search",
    "acme.tool.contract.*",
  ]) {
    expect(validateWebviewCapabilityNames([`commands.discover:${id}`])).toHaveLength(1);
  }
});
