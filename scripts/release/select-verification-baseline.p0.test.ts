import { expect, test } from "bun:test";
import { selectVerificationBaseline } from "./select-verification-baseline";

test("verification upgrades an extension-only candidate from an older published host", () => {
  expect(selectVerificationBaseline("0.50.1", [{ tagName: "pstdio@0.50.1" }, { tagName: "pstdio@0.50.0" }])).toBe(
    "pstdio@0.50.0",
  );
});

test("verification uses the latest published host when the candidate advances it", () => {
  expect(selectVerificationBaseline("0.50.2", [{ tagName: "pstdio@0.50.1" }, { tagName: "pstdio@0.50.0" }])).toBe(
    "pstdio@0.50.1",
  );
});

test("verification selects the highest older stable host regardless of release publication order", () => {
  expect(
    selectVerificationBaseline("0.50.1", [
      { tagName: "pstdio@0.49.9" },
      { tagName: "pstdio@0.51.0" },
      { tagName: "pstdio@0.50.1-nightly.20261203100504" },
      { tagName: "another-package@0.50.0" },
      { tagName: "pstdio@0.50.0" },
    ]),
  ).toBe("pstdio@0.50.0");
});

test("verification fails closed when no older published stable host exists", () => {
  expect(() => selectVerificationBaseline("0.50.1", [{ tagName: "pstdio@0.50.1" }])).toThrow("older than 0.50.1");
  expect(() => selectVerificationBaseline("0.50.1", [])).toThrow("older than 0.50.1");
  expect(() => selectVerificationBaseline("invalid", [])).toThrow("Invalid stable candidate version");
});
