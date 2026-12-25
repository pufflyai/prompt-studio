# Skill Browser

Install Skill Browser from the extension catalog. Open **Skills** above Settings in the project navigation footer; the first skill opens automatically. Opening Skills resolves the first skill before navigating, so one Back returns to the previous view and Forward restores the skill. Direct links to the Skills landing page show the first skill without redirecting. The sidebar groups skills by the extension that provides them; project skills have their own group.

The native read-only file viewer shows the filename in its standard header. Choose **Skill details** above the file to open or close a panel on the right. The panel uses the shared parameter editor for **Info** and the standard file tree for **Files**; both sections collapse. Closing the panel keeps the selected file.

The browser reads the project's resolved skill catalog through the public extension API. **Prompt Studio Skills** is a separate collection of skills for using Prompt Studio and authoring extensions.

Agents read the same catalog:

```sh
pst pstdio.pstdio-skill-browser list --json
pst pstdio.pstdio-skill-browser read --name create-pstdio-extension --json
```
