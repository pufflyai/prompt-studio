import { expect, test } from "bun:test";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { releaseExtensionApi } from "../release/extension-runtime-hosts";
import { checkExtensionApiVersions } from "./verify-extension-api-version";

test("the shipping catalog follows main's API while Records remains opt-in", () => {
  expect(releaseExtensionApi).toBe(legacyExtensionApi);
  expect(releaseExtensionApi.storage).toBe("legacy");
  expect(releaseExtensionApi.apiVersion).toBe(EXTENSION_API_VERSION);
  expect(recordsExtensionApi.apiVersion).toBe(EXTENSION_API_VERSION);
  const manifests = [
    { file: "older", enginesPstdio: "^0.6.8" },
    { file: "dual", enginesPstdio: "^0.6.8 || ^0.7.0" },
    { file: "current", enginesPstdio: "^0.7.0" },
    { file: "future", enginesPstdio: "^0.7.1" },
  ];
  const incompatible = [expect.stringContaining("older:"), expect.stringContaining("future:")];
  expect(checkExtensionApiVersions(manifests)).toEqual(incompatible);
  expect(checkExtensionApiVersions(manifests, recordsExtensionApi.apiVersion)).toEqual(incompatible);
  expect(checkExtensionApiVersions(manifests, "0.6.8")).toEqual([
    expect.stringContaining("current:"),
    expect.stringContaining("future:"),
  ]);
});
