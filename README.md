# Pāne&PDF

Private PDF tools that run entirely in your browser.

Write, merge, split, annotate, reorganize, compress and convert PDFs without uploading anything. Files are processed on your device and stored in your browser, and no backend exists.


## Features

| Tool | What it does |
|---|---|
| **Write** | A word-processor style editor that starts from a blank page and exports a real PDF. See [Write: the document editor](#write-the-document-editor). |
| **Library** | Stores PDFs in your browser (IndexedDB). They are still there after a refresh. Shows storage use and lets you delete files or clear everything. |
| **Viewer** | Scrollable preview with zoom. Pages render only when they come into view. |
| **Images to PDF** | Combine JPG, PNG, WebP and other images into one PDF. Reorder them, and choose A4 or match-the-image page size. |
| **PDF to Images** | Render every page to PNG or JPG at 96, 150 or 300 dpi. Multi-page results download as a ZIP. |
| **Merge & Split** | Merge in a chosen order. Split into single pages or by ranges such as `1-3, 5, 7-9`. |
| **Organize pages** | Drag to reorder, rotate, delete and duplicate pages. Save as a copy or over the original. |
| **Annotate** | **Edit existing text:** click any line of text in the PDF to change, delete or restyle it (size, font family, color, bold, italic, alignment). Also add text, highlights, boxes and drawings. Undo/redo, and everything stays editable after saving. |
| **Compress** | Optimize the structure (lossless), or reduce quality by turning pages into compressed images. |

Every result can be downloaded, and is also saved to the Library. Saving over an original keeps its last 5 versions in history.

## Write: the document editor

Open **Tools → Write a document** (or "Start a blank document" on the home screen). The Write home lists your documents; **Create New Document** opens a blank A4 page.

**Documents**
- Rename, duplicate, delete and reopen documents; each shows its last-modified time.
- Autosave (about 0.8 s after you stop typing), a Save button and a status indicator. Documents survive a refresh.
- Documents are stored in IndexedDB (`prefs` store, keys `wmeta:<id>` and `wdoc:<id>`). The document itself is structured JSON (Tiptap/ProseMirror), which is the source of truth.

**Writing and formatting**
- Normal text, Heading 1–4, quote, code block, bulleted, numbered and nested lists, horizontal rule, page break.
- Bold, italic, underline, strikethrough, superscript, subscript, font family, font size (with +/− and a custom box), text colour, highlight, alignment, line spacing, letter spacing, paragraph spacing, indentation, clear formatting, Format Painter, undo and redo.
- Colour picker with presets, a custom picker, HEX and RGB.
- Clipboard: `Ctrl+X`, `Ctrl+C`, `Ctrl+V` keep formatting inside the editor and from web pages. `Ctrl+Shift+V` pastes plain text. Cut and paste are separate undo steps. Other shortcuts: `Ctrl+B/I/U`, `Ctrl+Z/Y`, `Ctrl+K` (link), `Ctrl+S` (save).

**Media, tables and links**
- Images: upload, drag and drop, or paste. Resize with the corner handle, rotate, crop, align, add a caption and a border, replace or delete. Images are validated (PNG, JPEG, WebP, GIF, up to 15 MB) and downscaled to at most 2000 px.
- Tables: choose rows and columns, add or remove rows and columns, header row.
- Links: web, email (`mailto:`) and phone (`tel:`). Edit or remove them. They stay clickable in the exported PDF.

**Pages**
- A4, A3, US Letter, US Legal or a custom size; portrait or landscape; margins; page colour; page border; header and footer (`{page}` and `{pages}` are replaced by numbers); automatic page numbers.
- Real page sheets in the editor, with zoom, page navigation, an outline of headings, and a page list where pages can be moved, duplicated and deleted.

**Export**
- Quality: Standard, High quality or Compressed (controls how images are re-encoded).
- All pages or a selection such as `1-3, 5`.
- **Save to Library** (exporting again replaces the earlier export) or **Download PDF**. The top bar also has a quick **Download**.
- Text stays real, selectable text. Headings, fonts, colours, highlights, spacing, tables, images, links, headers, footers, numbering, borders and backgrounds are carried into the PDF.

**How the editor and the PDF stay in step**
The editor decides where each page breaks (whole paragraphs, table rows and list items move to the next page together). The exporter follows those break points and uses the same spacing rules (`src/styles/write.css` and `src/services/pdf/writeLayout.js` must be kept in sync). In rare cases a very long single paragraph can cross a page edge in the editor; the PDF still flows it correctly.

## Privacy

> Your documents are processed locally in your browser. Pāne&PDF does not upload your PDF files to its servers.

This is enforced, not only promised:

- There is no application backend, database or file-upload endpoint.
- `vercel.json` and `public/_headers` set a Content-Security-Policy with `connect-src 'self' blob: data:`. The browser blocks any request to another site.
- No analytics. Fonts are bundled with the app and PDF.js is served from the same origin.
- PDF binaries are never put in `localStorage`. They are stored in IndexedDB only.

If you add analytics or any external service, update the CSP and the privacy statement in `src/config/app.js`. The statement is only true while the app really sends no document data anywhere.

## Tech stack

React 18 · Vite · JavaScript · Tailwind CSS · React Router · Lucide React · PDF.js (rendering) · pdf-lib (editing and PDF creation, in a Web Worker) · Tiptap / ProseMirror (the Write editor) · Canvas API (images) · IndexedDB (storage) · OPFS helpers (optional temp files) · JSZip (multi-file downloads)

## Getting started

You need **Node.js 18 or newer**.

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # static site in dist/
npm run preview    # serve the production build locally
```

Run `npm install` again whenever `package.json` changes (for example after copying in an update). If the dev server was running at the time, stop it and start it with `npm run dev -- --force` so Vite rebuilds its package cache.

Commit `package-lock.json` after your first install so every deploy uses the same versions.

## Project structure

```
src/
  config/       App name, privacy text, limits (app.js) · Home tiles and Tools menu (tools.js)
  styles/       theme.css: colors, radius and fonts as design tokens · write.css: the document editor page
  ui/           Buttons, cards, dropzone, alerts. Presentation only, no app logic
  layout/       Top bar, Tools menu, page frame, privacy footer
  components/   Shared pieces: PdfPage, DocPicker, DocThumb, ResultPanel, StoragePanel, ErrorBoundary
  pages/        One file per screen: Home, Library, Viewer, ImagesToPdf, PdfToImages,
                MergeSplit, Organize, Annotate, Compress, WriteHome, WriteEditor
  write/        The document editor (see below)
  hooks/        useLibrary, usePdfDocument, useTask
  services/
    storage/    IndexedDB, Blob URL tracking, OPFS helpers, quota checks
    pdf/        PDF.js loading and rendering, image helpers, worker client (engine.js),
                writeLayout.js (turns an editor document into a PDF)
  workers/      pdf.worker.js: merge, split, organize, annotate, optimize, write
  lib/          Formatting, page-range parsing, downloads
```

Inside `src/write/`:

| File | Purpose |
|---|---|
| `extensions.js` | Custom Tiptap extensions: font size, family and letter spacing, line and paragraph spacing, indentation, page break, resizable image, live pagination, undo boundaries |
| `Toolbar.jsx`, `Panels.jsx`, `Dialogs.jsx`, `ColorPicker.jsx` | Formatting toolbar, left and right sidebars, link, table, crop and export dialogs, colour picker |
| `pageSettings.js` | Page sizes, margins and header/footer placement shared by the editor and the exporter |
| `store.js` | Saving, listing, renaming, duplicating and deleting documents |
| `exportPdf.js`, `textSafe.js`, `images.js` | Export preparation (image quality, text clean-up) and image validation, rotate and crop |

Layers depend only downward: pages → components and ui → hooks → services → workers. Restyling `ui/` or `theme.css` cannot affect processing or storage.

## Customizing

| I want to change… | Edit |
|---|---|
| Colors, radius, fonts, dark mode | `src/styles/theme.css` |
| Buttons, cards, dropzone, alerts | `src/ui/*` |
| Top bar, Tools menu, footer | `src/layout/*` |
| Home tiles and Tools menu entries | `src/config/tools.js` (add the route in `src/App.jsx`) |
| Home screen | `src/pages/Home.jsx` |
| App name, privacy text, limits | `src/config/app.js` (also the `<title>` in `index.html`) |
| One tool's screen | `src/pages/<Tool>.jsx` |
| Saving, loading, deleting documents | `src/services/storage/*` (Write documents: `src/write/store.js`) |
| PDF editing logic | `src/workers/pdf.worker.js` and `src/services/pdf/engine.js` |
| How Write documents look and break across pages | `src/styles/write.css` and `src/services/pdf/writeLayout.js` (keep them in sync) |
| Write toolbar, sidebars and dialogs | `src/write/*` and `src/pages/WriteEditor.jsx` |

## Deploy

The app is a static site. It needs no server.

**Vercel:** import the repository, keep the Vite preset, deploy. `vercel.json` adds page routing and the security headers.

**Cloudflare Pages:** build command `npm run build`, output directory `dist`. `public/_headers` adds the security headers, and page routing works by default.

After deploying, open the browser's Network tab, use a few tools, and confirm only requests to your own site appear.

## Limitations

- **Storage is per browser.** Clearing site data, or the browser evicting it when disk space is low, removes your files and your Write documents. The Library has a "Keep my files" button that asks the browser for persistent storage.
- **Large files.** Files over 150 MB are rejected on import, and very large PDFs may run out of memory on low-end devices. The app shows an error rather than crashing.
- **Password-protected PDFs** are not supported. Remove the password first.
- **Compress, "Reduce quality" mode** turns pages into images, so text can no longer be selected or searched.
- **Editing existing text** (Annotate) works by placing a patch over the original line and drawing the new text on top, using standard PDF fonts (Helvetica, Times, Courier). The look can differ slightly from the original font, only Latin characters are supported, and the original text stays in the file's data underneath, so it is not a way to redact sensitive information. Scanned pages, rotated pages and rotated text can't be detected.
- **Write fonts and characters.** Write uses the built-in PDF fonts (Helvetica, Times, Courier). Emoji, symbols and non-Latin scripts are replaced with "?" in the PDF, and the export dialog tells you how many were replaced.
- **Write features not included:** text wrapping around images, shapes and icons, merged table cells, and page thumbnails (the page list shows a text preview). Moving or duplicating a page inserts page breaks around it.
- **Changing page order** with Organize discards the editable annotations (the marks already saved in the PDF stay).
- **Private browsing** may block or limit IndexedDB. The app shows a clear message when storage is unavailable.
- OPFS is included as an optional helper for temporary files. It is not used during processing yet.

## Troubleshooting

| Problem | Fix |
|---|---|
| White screen, or "Something went wrong" after copying in an update | Run `npm install`, stop the dev server, start it with `npm run dev -- --force`, then hard-refresh the browser (Ctrl+Shift+R). The error screen shows the real message if something else is wrong. |
| "Browser storage is unavailable" | Leave private mode, or allow site data for the site. |
| "Browser storage is full" | Delete documents in the Library, or use "Clear all documents". |
| "This file is corrupted or not a valid PDF" | The file can't be read. Try re-exporting it from the original program. |
| Blank page after deploy | Make sure the build output is `dist` and the SPA rewrite is active (included for Vercel and Cloudflare Pages). |
| Worker crashed message | The file is likely too large for this device. Try a smaller file, or split it first. |
| A Write document is missing | Documents live in this browser only. Check you are on the same browser and site address, and that site data was not cleared. |

## Browser support

Current versions of Chrome, Edge, Firefox and Safari. The app needs IndexedDB, Web Workers and Canvas.

