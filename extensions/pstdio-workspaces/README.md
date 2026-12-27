# Workspaces

Workspaces lets you browse project files and give agents their own copy of a Git repository to work in.

Install it from **Extensions**, or run:

```sh
pst extensions add pstdio.workspaces
```

It adds a **Project Workspaces** group to the sidebar:

- **Files** opens the files of your project folder.
- **Workspaces** lists your workspaces by device. Open one to see its files, changes and history.

**Create workspace** makes a Git worktree: a separate folder on a new branch. This needs Git and a repository with at least one commit. Browsing files does not need Git.

[Workspaces](../../documentation/guides/features/0009-workspaces.md) shows how to start agents in a workspace and merge their work. See the [workspace commands](../../documentation/references/cli/0005-workspaces.md) to do the same from a terminal.
