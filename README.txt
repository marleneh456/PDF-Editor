PAPERWORK — PDF EDITOR
======================

GET STARTED (LAPTOP)
1. Extract this ZIP. Keep the full folder together, including vendor/.
2. Open index.html in a current Chrome, Edge, Firefox or Safari browser.
3. Use Import PDF to open each PDF as a separate document tab, or select
   + New to create a blank document. The first imported PDF can replace
   an untouched empty untitled document.
4. To add PDF pages to the current document without opening another tab,
   choose More (...) > Insert PDF pages into current tab.

DOCUMENT TABS
- Select any document tab to return to its own pages, edits and current page.
- Create new tabs using + New. Rename the selected document at the top.
- Each tab has independent undo/redo history during the session.
- Close a tab using its X; it remains saved. More (...) > Closed documents
  lets you reopen it or permanently delete it if you no longer need it.
- The document tab row scrolls horizontally on small screens.
- Open tabs, closed documents, and the current tab are restored from local
  browser storage. Existing single-document autosaves migrate automatically.

PHONE / TABLET
- For reliable access from your phone, publish the contents of this folder
  to a static HTTPS host (for example, GitHub Pages). Open the website in
  your phone browser. No backend API or account is required by the editor.
- The editing toolbar scrolls horizontally. Pages opens the page drawer;
  Setup opens paper or selected-object properties. Use Pan to scroll around
  the page and Select to move/resize annotations. Drag with a finger or stylus.
- Direct opening of local HTML folders is restricted on some phones,
  particularly iPhone, so hosting the files is recommended on mobile.

PAGES AND BACKGROUNDS
- Page setup: Letter, A4, Legal, A5, square, custom size and orientation.
- Blank, lined, grid, dot-grid, wide-ruled and music staff paper.
- Choose a paper color; use an image as the current page or as a new page.
- Page image options: fit, fill (crop), and stretch.
- Add, duplicate, reorder, delete, and navigate pages.
- Add a page defaults to Same as current page (size) and Same page style.
  This retains the exact paper dimensions, orientation, color, style and
  image/PDF background, but starts without added objects. Choose a different
  size/style or change the Landscape checkbox to customize the new page.
  Duplicate still copies the complete page with all added objects.
- Select a page and open Page setup to change its background.
  Selecting a paper style removes the background image; Undo restores it.

EDITING
- Select: click/tap an object to move it. Drag a corner to resize; drag the
  handle above an object to rotate. Properties also provides numeric position,
  size and rotation, duplicate, layer order, and delete controls.
- Text: tap the page, type, then click elsewhere or press Ctrl+Enter.
  Double-click a text box to edit, or use Edit on page in Properties.
  Font family, font size, color, bold, italic, underline, strikethrough
  and alignment apply to the entire selected text box or sticky note.
- Sticky: place a colored note anywhere, then type. Change the sticky
  background color in Properties.
- Pen, Highlight, Line, Arrow, Box and Circle: drag on the page.
  Customize colors, width, opacity and shape fill. Keep drawing without
  reselecting tools. Erase removes added objects, not original PDF contents.
- Image adds a movable, resizable image object; Page image updates the background.
- Undo/Redo and keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Y or
  Ctrl/Cmd+Shift+Z; Ctrl/Cmd+C and V for selected objects; Delete to remove.
  V selects, T adds text, P draws, H highlights.
- Use Fit or the plus/minus zoom buttons. Use Pan to scroll at higher zoom.

SAVE AND EXPORT
- Each document autosaves locally in the browser's IndexedDB when available.
  Do not clear site data if you want to keep your work.
- More (...) > Save current editable project exports a .paperwork.json backup
  for the chosen tab. Choose Open editable project in a tab to restore it
  separately, including editable objects. Save each tab separately for backups.
  This is also the way to manually move a project between phone and laptop.
- Download PDF exports all pages of the selected document or its current page,
  at your chosen quality. Other document tabs are not included.
  The PDF preserves the page dimensions and includes all visible edits.
  An exported PDF has flattened, rasterized pages, so original PDF text is
  not directly editable/searchable and annotations cannot be individually
  selected in another PDF viewer. Use the editable project file to continue
  editing. The bundled PDF.js reader supports common PDFs, but complex PDFs
  or very large documents may require more memory, especially on phones.
- Your documents are processed on your device; no server upload occurs.
  There is no automatic device sync in this version.

FILES
index.html     Website layout
style.css      Responsive styles
app.js         Editor, page operations, drawing, local autosave
pdf.js         PDF import and export
vendor/        Bundled offline Mozilla PDF.js 5.6.205 and resource licenses

PDF.js is distributed under the Apache License 2.0; its license and all
included resource licenses are retained in vendor/.
