# Karaca MD

A WYSIWYG Markdown editor for VS Code by **berkantkaraca**.

![Karaca MD in Live mode: formatted headings, task list, table and a Mermaid diagram with zoom controls](docs/images/screenshot-live.png)

## Use

![Split mode: Markdown source next to the rendered preview](docs/images/screenshot-split.png)

Open a `.md` file with **Karaca MD Editor**.

- **Live:** edit formatted text directly.
- **Source:** edit Markdown code.
- **Split:** view source and preview side by side.
- **Reading:** view the document without editing.

The toolbar supports formatting, lists, tables, links, images, math and Mermaid diagrams.
In Live mode, paste rich text from Confluence or other web pages with **Ctrl+V**.
Headings, bold/italic text, lists, links, tables and code blocks stay formatted.
Use **Ctrl+Shift+V** to paste plain text.
Tables are saved as Markdown pipe tables. Extra empty paragraphs are saved as
blank lines, without HTML tags. Merged cells and visual table styles are flattened.

Hover over a table cell for quick row/column actions, or use the **Table** menu.
Select a full row or column and press **Delete** or **Backspace** to remove it.
Inside a table, **Alt+Shift+↑/↓** inserts a row above/below;
**Alt+Shift+←/→** inserts a column left/right.
Use **Ctrl+S** to save and **Ctrl+F** to find text. Click links to follow them, including table-of-contents links in Live mode.

Use **Image → Choose file…** to select a local image. Images are copied to the
visible `assets/` folder as `img-<timestamp>`. On save, unused generated images
are removed after checking other Markdown files in the workspace (or document folder).
Undo restores removed images from a local recovery copy outside the project.
Click an image in Live, Reading or the Split preview to enlarge it. Use the mouse wheel or **+ / −** to zoom, drag to pan, and click the percentage to fit the image again. Press **Esc** to close the preview.
Mermaid diagrams offer GitHub-style controls on hover: expand, copy the source, pan with the arrows, zoom and reset.
Code blocks offer **Copy code** for plain text and **Copy Markdown** for the complete fenced block. Copying a selection inside a code block copies only the selected code.

Git changes are marked against the last commit: green for added content, blue
for modified content and red for deletions. Unsaved edits are included. Source
mode shows line markers; formatted modes show markers beside paragraphs and sections.
Adjacent changes form a continuous line. Working Tree comparisons scroll together.

Markdown comparisons default to VS Code's Text Diff Editor on versions that
support `workbench.diffEditorAssociations`. To see a formatted comparison, open
the diff and choose **Reopen Editor With… → Karaca MD Editor**. Karaca compares
the open documents, with a read-only original on the left and view and change
navigation controls on the right. Source highlights changed lines and the
changed text within a line. Live, Split and Reading highlight affected Markdown
blocks; tables highlight only the changed rows. Use Text Diff Editor for the agent's native review controls.

## Settings

Open the gear with the build number to set the font size, copy format, language, startup view,
Source line wrapping and line numbers, or Git indicators. English is the default.
VS Code also exposes these preferences under **Karaca Md** in Settings.
Hold **Ctrl** and scroll over the document to change the font size quickly.
**Copy format** controls what a Live mode selection becomes in plain-text apps:
Markdown (default) or plain text without Markdown syntax. Apps that accept rich
text still receive the formatted version.

## Browser edition

Run `npm install`, `npm run build:web`, then `npm run preview:web`.
Open the printed URL for the landing page or add `/editor/` to open the editor.
You can open a local Markdown file, edit it in any of the four modes, and download
the result with **Download .md** or **Ctrl/Cmd+S**.
The browser keeps one local draft per editor URL. Download a copy before clearing
site data or switching devices. There is no account, file upload, or cloud sync.
Images added in the browser are embedded in the Markdown. For an imported
file with relative image paths, keep the downloaded file beside the original assets.
Workspace and Git tools are available in the VS Code extension.

For Coolify, connect this repository and choose the **Dockerfile** build pack.
Use the repository root as the base directory, the root `Dockerfile`, and
**Ports Exposes: 80**. The site serves the landing page at `/` and the editor at
`/editor/`. No environment variables, volume, or database is needed.
For another static host, copy the entire `out/web/` directory. It can also be served
under a path such as `/karaca-md/`.

## Development

```powershell
npm install
npm run compile
npm test
```

Press **F5** in VS Code to try the extension. The current build is **paket-44**.
