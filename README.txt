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
- On both laptop and phone, Pages in the toolbar opens or closes the
  page drawer. It starts closed and stays over the workspace so opening
  it does not change the page zoom. Select a thumbnail to switch pages
  and close the drawer.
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
  handle above an object to rotate. The live degree label beside the handle
  shows whole numbers from 0° to 360° (both 0° and 360° are upright). Enter an exact
  whole-number angle in Properties. The number is never included in the PDF.
  Every selected object has a red X button
  that deletes the entire object, even while editing text or selecting table
  cells. Undo restores it. The X is an editor control, not part of the PDF.
  Properties also provides numeric position,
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
  Ctrl/Cmd+Shift+Z; Ctrl/Cmd+C and V for selected objects; Backspace or Delete to remove.
  V selects, T adds text, P draws, H highlights.
- Fit is the 100% zoom baseline. Plus/minus change zoom by 10 percentage
  points (90%, 100%, 110%, etc.), from 10% to 400%. Each tab remembers
  its zoom. Pinch two fingers apart on the PDF to zoom in, and together
  to zoom out, on phones and touchscreen laptops. Laptop touchpads also
  support pinch zoom where the browser reports trackpad gestures. Ctrl +
  mouse wheel over the PDF works as another zoom option. Use Pan to scroll
  at higher zoom. Zoom only changes the view, not your PDF content. The viewport
  reserves scrollbar space and ignores scrollbar-only resize events so
  the canvas stays steady during editing and zooming.

TABLES AND CHARTS (WHITEBOARD STUDIO WORKFLOW)
- Select Table on the toolbar. The designer uses the Whiteboard Studio
  methods: clickable style previews, selectable size grid, 30 rows and
  20 columns, optional content templates, and an interactive live preview.
- Select multiple cells by tapping individually or dragging across a
  range. Tap again to deselect. Edit words mode opens the editable grid.
  Text, shading and borders can apply to the whole table, selected cells,
  a single cell, a row, or a column.
- Choose text font, size, alignment and style, per-word color/highlight,
  named border layouts, line style, border thickness, and custom shading.
  Insert/delete rows or columns and clear cell contents in the designer.
  Select Insert table or Save changes to apply; Cancel leaves it unchanged.
- On the document page, select a table to show its editing toolbar.
  Select multiple cells, Edit words or Move table choose the interaction.
  In Edit words, tap any cell to type; Tab/Shift+Tab navigates horizontally,
  Enter navigates down, Shift+Enter adds a line, Escape commits. Touch
  devices also have Previous/Next/Done buttons while editing.
- Delete words clears selected cell text, keeping formatting. Delete cells
  removes the selected cells, collapses fully selected rows/columns and
  shifts remaining cells left in partial rows, padding empty slots as needed.
  Selecting every cell and deleting removes the table on the page; in the
  designer it leaves one blank cell. Delete table removes the entire table
  regardless of cell selection. Backspace/Delete removes selected cells or
  the selected object; while typing, it edits text normally. Undo restores
  deleted objects or cells. Select a chart to see its Delete chart button.
- Copy words copies text only; Copy cells keeps cell formatting and borders.
  Paste cells / words pastes at the selected cell and expands rows/columns
  if necessary. Copy table and Paste table duplicate an entire styled table.
  Ctrl+C/Ctrl+V (Cmd on Mac), native text editing, and the Paste toolbar
  button are supported. Paste permissions depend on the browser.
- Chart opens the Whiteboard-style chart designer with live type previews
  for column, horizontal bar, line, area, pie and doughnut charts.
  Customize up to 24 data rows, individual point colors, palette, title,
  font, size, axis titles, values, category labels, legend placement,
  percentages, gridlines, line/marker sizes, background, and outline.
  Pie and doughnut charts require nonnegative values and a positive total.
- Existing tables/charts from the previous Paperwork version migrate to the
  new editable structure. The rest of the PDF editor is unchanged.
- Objects can be moved, resized, rotated, duplicated, layered, deleted,
  and undone/redone. They remain editable in autosaves/project backups and
  are rendered in page thumbnails and downloaded PDFs.
- The designers, grid, and table toolbar scroll on small screens.
  Zoom into a page or use the larger designer grid for precise cell edits.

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


DEVICE SYNC & STORAGE MANAGER
----------------------------
Device Sync and Storage Manager appear below the top bar on both phone and laptop.
The existing PDF Editor local database is preserved. Sync is optional.
