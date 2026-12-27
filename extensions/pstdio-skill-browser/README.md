# Skill Browser

Install Skill Browser from the extension catalog. Open **Skills** above Settings in the project navigation footer to list the installed skills, grouped by the extension that provides them; project skills have their own group. Choose a skill to open it. Back returns to the list.

The native read-only file viewer shows the filename in its standard header. Choose **Skill details** above the file to open or close a panel on the right. The panel uses the shared parameter editor for **Info** and the standard file tree for **Files**; both sections collapse. Closing the panel keeps the selected file.

The browser reads the project's resolved skill catalog through the public extension API. **Prompt Studio Skills** is a separate collection of skills for using Prompt Studio and authoring extensions.

Agents read the same catalog:

```sh
pst pstdio.pstdio-skill-browser list --json
pst pstdio.pstdio-skill-browser read --name create-pstdio-extension --json
```
