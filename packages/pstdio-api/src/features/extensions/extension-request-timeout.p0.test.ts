import { describe, expect, mock, test } from "bun:test";
import { disableExtensionPreparationTimeout } from "./extension-request-timeout";

const projectId = "project-1";

describe("extension request timeout", () => {
  test.each([
    `/v1/projects/${projectId}/extensions/instance-1/upgrade`,
    `/v1/projects/${projectId}/extensions/install`,
  ])("keeps long-running extension mutations connected for %s", (pathname) => {
    const request = new Request(`http://localhost:19840${pathname}`, { method: "POST" });
    const timeout = mock(() => {});

    disableExtensionPreparationTimeout(request, { timeout });

    expect(timeout).toHaveBeenCalledWith(request, 0);
  });

  test.each(["", "/ui", "/appearance"])("keeps cold project extension metadata reads connected for %s", (suffix) => {
    const request = new Request(`http://localhost:19840/v1/projects/${projectId}/extensions${suffix}`);
    const timeout = mock(() => {});
    disableExtensionPreparationTimeout(request, { timeout });
    expect(timeout).toHaveBeenCalledWith(request, 0);
  });

  test("keeps an explicit extension reload connected during source validation", () => {
    const request = new Request(`http://localhost:19840/v1/projects/${projectId}/extensions/selected/reload`, {
      method: "POST",
    });
    const timeout = mock(() => {});
    disableExtensionPreparationTimeout(request, { timeout });
    expect(timeout).toHaveBeenCalledWith(request, 0);
  });

  test("keeps project opening connected until the restored folder is ready", () => {
    const request = new Request(`http://localhost:19840/v1/projects/${projectId}/open`, { method: "POST" });
    const timeout = mock(() => {});
    disableExtensionPreparationTimeout(request, { timeout });
    expect(timeout).toHaveBeenCalledWith(request, 0);
  });

  test("keeps a saved view read connected while the extension resolves its board fields", () => {
    const request = new Request(`http://localhost:19840/v1/projects/${projectId}/boards/planner.tickets/views`);
    const timeout = mock(() => {});
    disableExtensionPreparationTimeout(request, { timeout });
    expect(timeout).toHaveBeenCalledWith(request, 0);
  });

  test.each([
    ["DELETE", "/v1/workspaces/workspace-1"],
    ["POST", "/v1/workspaces/workspace-1/merge"],
    ["POST", "/v1/workspaces/workspace-1/remove-worktree"],
    ["DELETE", `/v1/projects/${projectId}`],
    ["POST", `/v1/account/projects/${projectId}/remove-local`],
    ["POST", `/v1/projects/${projectId}/extensions/commands/example.tool.command.open-preview/execute`],
  ])("keeps %s %s connected during workspace launch or cleanup", (method, pathname) => {
    const request = new Request(`http://localhost:19840${pathname}`, { method });
    const timeout = mock(() => {});
    disableExtensionPreparationTimeout(request, { timeout });
    expect(timeout).toHaveBeenCalledWith(request, 0);
  });

  test.each([
    ["GET", `/v1/projects/${projectId}/extensions/other`],
    ["GET", "/v1/workspaces/workspace-1"],
    ["DELETE", `/v1/projects/${projectId}/extensions/instance-1`],
    ["POST", "/v1/workspaces/workspace-1/unknown"],
    ["POST", `/v1/projects/${projectId}/extensions/commands/example.tool.command.open-preview/unknown`],
  ])("keeps the server timeout for %s %s", (method, pathname) => {
    const request = new Request(`http://localhost:19840${pathname}`, { method });
    const timeout = mock(() => {});

    disableExtensionPreparationTimeout(request, { timeout });

    expect(timeout).not.toHaveBeenCalled();
  });
});
