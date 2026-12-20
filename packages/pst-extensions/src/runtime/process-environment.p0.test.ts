import { describe, expect, test } from "bun:test";
import {
  createBackendWorkerEnvironment,
  createExtensionInstallEnvironment,
  createExtensionProcessEnvironment,
} from "./process-environment";

describe("createExtensionProcessEnvironment", () => {
  test("preserves Windows runtime variables and merges overrides without case duplicates", () => {
    const env = createExtensionProcessEnvironment(
      {
        Path: "old",
        COMSPEC: "cmd.exe",
        SYSTEMROOT: "C:\\Windows",
        PSMODULEPATH: "C:\\Modules",
        AppData: "roaming",
        LocalAppData: "local",
        openai_api_key: "secret",
      },
      { PATH: "new" },
      "win32",
    );
    expect(env).toEqual({
      PATH: "new",
      ComSpec: "cmd.exe",
      SystemRoot: "C:\\Windows",
      PSModulePath: "C:\\Modules",
      APPDATA: "roaming",
      LOCALAPPDATA: "local",
    });
  });

  test("adds only the requested host variables, keeping their values out of every other child", () => {
    const host = { Gh_Token: "primary", GITHUB_TOKEN: "fallback", OTHER_TOKEN: "private" };
    expect(createExtensionProcessEnvironment(host, {}, "win32", ["GH_TOKEN"])).toEqual({ GH_TOKEN: "primary" });
    expect(createExtensionProcessEnvironment(host, {}, "linux", ["GITHUB_TOKEN"])).toEqual({
      GITHUB_TOKEN: "fallback",
    });
    expect(createExtensionProcessEnvironment(host, {}, "win32")).toEqual({});
    expect(createExtensionInstallEnvironment(host, "win32")).toEqual({});
  });

  test("refuses explicit env that would replace a requested host variable", () => {
    expect(() =>
      createExtensionProcessEnvironment({ GH_TOKEN: "host" }, { gh_token: "forged" }, "win32", ["GH_TOKEN"]),
    ).toThrow("envFromHost");
    expect(() =>
      createExtensionProcessEnvironment({ GH_TOKEN: "host" }, { GH_TOKEN: "forged" }, "linux", ["GH_TOKEN"]),
    ).toThrow("envFromHost");
  });

  test("reports a requested variable the host does not have instead of sending an empty value", () => {
    expect(() => createExtensionProcessEnvironment({ PATH: "/bin" }, {}, "linux", ["GH_TOKEN"])).toThrow(
      expect.objectContaining({ code: "process_environment_unavailable" }),
    );
  });

  test("never forwards reserved runtime or registry credentials, even when requested", () => {
    const host = { PSTDIO_API_TOKEN: "runtime-secret", NPM_TOKEN: "registry-secret" };
    expect(() => createExtensionProcessEnvironment(host, {}, "linux", ["PSTDIO_API_TOKEN"])).toThrow("reserved");
    expect(() => createExtensionProcessEnvironment(host, {}, "linux", ["NPM_TOKEN"])).toThrow("reserved");
  });

  test("keeps Unix environment names case sensitive", () => {
    expect(createExtensionProcessEnvironment({ Path: "ignored", PATH: "/bin" }, {}, "linux")).toEqual({ PATH: "/bin" });
  });

  test("inherits only runtime-safe host variables and explicit overrides", () => {
    const env = createExtensionProcessEnvironment(
      {
        BUN_INSTALL: "/opt/bun",
        PATH: "/bin",
        HOME: "/home/tester",
        LANG: "en_US.UTF-8",
        LC_ALL: "en_US.UTF-8",
        LOGNAME: "tester",
        USER: "tester",
        VOLTA_HOME: "/opt/volta",
        PSTDIO_API_TOKEN: "runtime-secret",
        OPENAI_API_KEY: "provider-secret",
        GITHUB_TOKEN: "github-secret",
        NODE_OPTIONS: "--require malicious.js",
        SSH_AUTH_SOCK: "/tmp/agent.sock",
      },
      { PSTDIO_SESSION_ID: "session-one", CUSTOM_VALUE: "explicit" },
    );

    expect(env).toEqual({
      BUN_INSTALL: "/opt/bun",
      PATH: "/bin",
      HOME: "/home/tester",
      LANG: "en_US.UTF-8",
      LC_ALL: "en_US.UTF-8",
      LOGNAME: "tester",
      USER: "tester",
      VOLTA_HOME: "/opt/volta",
      PSTDIO_SESSION_ID: "session-one",
      CUSTOM_VALUE: "explicit",
    });
  });
});

describe("createExtensionInstallEnvironment", () => {
  test("inherits package network configuration without exposing unrelated host secrets", () => {
    const env = createExtensionInstallEnvironment(
      {
        PATH: "/bin",
        HTTPS_PROXY: "https://proxy.example.com",
        http_proxy: "http://proxy.example.com",
        NO_PROXY: "127.0.0.1,localhost",
        BUN_CONFIG_REGISTRY: "https://registry.example.com",
        npm_config_registry: "https://npm.example.com",
        NPM_TOKEN: "registry-secret",
        NODE_EXTRA_CA_CERTS: "/certs/company.pem",
        npm_config_cafile: "/certs/npm.pem",
        SSL_CERT_FILE: "/certs/system.pem",
        PSTDIO_API_TOKEN: "runtime-secret",
        OPENAI_API_KEY: "provider-secret",
        GITHUB_TOKEN: "github-secret",
        NODE_OPTIONS: "--require malicious.js",
      },
      "linux",
    );

    expect(env).toEqual({
      PATH: "/bin",
      HTTPS_PROXY: "https://proxy.example.com",
      http_proxy: "http://proxy.example.com",
      NO_PROXY: "127.0.0.1,localhost",
      BUN_CONFIG_REGISTRY: "https://registry.example.com",
      npm_config_registry: "https://npm.example.com",
      NPM_TOKEN: "registry-secret",
      NODE_EXTRA_CA_CERTS: "/certs/company.pem",
      npm_config_cafile: "/certs/npm.pem",
      SSL_CERT_FILE: "/certs/system.pem",
    });
  });
});

test("old grants and workers cannot expose short runtime credentials", () => {
  const host = {
    PSTDIO_API_TOKEN: "legacy",
    PST_API_TOKEN: "short",
    pst_invocation_token: "invocation",
    PST_AUTOMATION_TOKEN: "automation",
    PST_PLUGIN: "plugin",
  };
  expect(createBackendWorkerEnvironment(host)).toEqual({ PST_PLUGIN: "plugin" });
  expect(() => createExtensionProcessEnvironment(host, {}, "win32", ["pst_api_token"])).toThrow("reserved");
  expect(createExtensionProcessEnvironment(host, {}, "linux", ["PST_PLUGIN"])).toEqual({ PST_PLUGIN: "plugin" });
});

test("an explicitly granted legacy provider name works without exposing a host token", () => {
  const grant = ["PST_API_TOKEN"];
  const host = { PST_API_TOKEN: "provider" };
  expect(createBackendWorkerEnvironment(host)).toEqual({});
  expect(createExtensionProcessEnvironment(host, {}, "linux")).toEqual({});
  expect(createExtensionProcessEnvironment(host, {}, "linux", grant)).toEqual(host);
  expect(createExtensionProcessEnvironment({ pst_api_token: "provider" }, {}, "win32", grant)).toEqual(host);
  for (const original of ["PSTDIO_API_TOKEN", "pstdio_invocation_token", "PSTDIO_AUTOMATION_TOKEN"]) {
    expect(() => createExtensionProcessEnvironment({ ...host, [original]: "provider" }, {}, "win32", grant)).toThrow(
      "reserved",
    );
  }
});
