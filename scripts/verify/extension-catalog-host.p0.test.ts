import { expect, test } from "bun:test";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { releaseExtensionApi } from "../release/extension-runtime-hosts";
import { checkExtensionApiVersions } from "./verify-extension-api-version";

test("the pre-cutover catalog rejects pilot-only tools even when the SDK exports the pilot API", () => {
  expect(EXTENSION_API_VERSION).toBe(recordsExtensionApi.apiVersion);
  expect(releaseExtensionApi.storage).toBe("legacy");
  const manifests = [
    { file: "current", enginesPstdio: "^0.6.8" },
    { file: "dual", enginesPstdio: "^0.6.8 || ^0.7.0" },
    { file: "pilot-only", enginesPstdio: "^0.7.0" },
  ];
  expect(checkExtensionApiVersions(manifests)).toEqual([expect.stringContaining("pilot-only:")]);
  expect(checkExtensionApiVersions(manifests, recordsExtensionApi.apiVersion)).toEqual([
    expect.stringContaining("current:"),
  ]);
});
