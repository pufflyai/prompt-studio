# Workspaces

Workspaces lets you give agents their own copy of a Git repository to work in.

Install it from **Extensions**, or run:

```sh
pst extensions add pstdio.workspaces
```

Open **Workspaces** in the sidebar to see workspaces by device, review changes and browse session history.

Install **Files** separately with `pst extensions add pstdio.files` to browse the project folder and show the **Files** tab in a workspace. The Code pack installs both extensions.

**Create workspace** makes a Git worktree: a separate folder on a new branch. This needs Git and a repository with at least one commit.

[Workspaces](../../documentation/guides/features/0009-workspaces.md) shows how to start agents in a workspace and merge their work. See the [workspace commands](../../documentation/references/cli/0005-workspaces.md) to do the same from a terminal.
