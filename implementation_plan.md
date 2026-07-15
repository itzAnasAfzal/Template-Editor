# Static HTML CMS — Electron Template Editor

A local Content Management Layer for static HTML websites. Non-technical users can edit text, images, and metadata visually without ever touching code — while the underlying HTML files are surgically updated and the original design is fully preserved.

---

## Architecture Overview

```
Electron App
│
├── main.js              ← Main process: file I/O, IPC, asset copy, HTML parse+save
├── preload.js           ← Secure bridge exposing IPC to renderer
│
├── renderer/
│   ├── index.html       ← Shell of the editor UI
│   ├── renderer.js      ← Panel logic, change tracking, history, undo
│   └── styles.css       ← Editor UI styles (dark, premium)
│
└── preview/
    └── inject.js        ← Injected into the WebView: selection mode, hover highlights, click → IPC
```

### Core Modules (in `main.js`)
| Module | Responsibility |
|---|---|
| **File Manager** | Open project folder, list HTML files, read file content |
| **HTML Parser** | Use `cheerio` to locate elements by CSS selector and patch values |
| **Asset Manager** | Copy user-chosen image into `website/assets/`, return new relative path |
| **Save Manager** | Receive a batch of `{file, selector, property, newValue}` changes and write them atomically |
| **IPC Router** | Bridge all renderer ↔ main communications |

---

## Proposed Changes

### [NEW] Package & Config

#### [NEW] package.json
- Electron + Cheerio + electron-builder dependencies
- Scripts: `start`, `build`

#### [NEW] .gitignore
- Standard Electron ignores

---

### [NEW] Main Process — `main.js`

Responsibilities:
- `ipcMain` handlers for every operation
- Open project folder dialog → load `index.html` (or let user pick any `.html`)
- Serve local files to the `<webview>` via a local file protocol or `loadURL('file://...')`
- **`save-changes`** IPC: receives array of change objects, uses Cheerio to patch and write each HTML file
- **`copy-asset`** IPC: `fs.copyFileSync` the chosen image into `project/assets/`, returns new `src`
- **`open-file-dialog`** IPC: opens native file picker for images
- Inject `preview/inject.js` into the webview after load

---

### [NEW] Preload — `preload.js`
- `contextBridge.exposeInMainWorld('editorAPI', {...})` — exposes only safe, named IPC methods to the renderer

---

### [NEW] Preview Injection — `preview/inject.js`

This script is injected into the **webview** (the live website):

- Defines `EDITABLE_TAGS = ['h1','h2','h3','h4','h5','h6','p','span','button','a','img','li','label','input','textarea']`
- **Selection Mode OFF** (default): website behaves exactly like Chrome — all events pass through normally
- **Selection Mode ON**:
  - `mouseover` → outlines hovered editable element with a CSS highlight ring + floating label badge
  - `click` → `e.preventDefault()`, `e.stopPropagation()`, sends element info up via `window.top.postMessage` or IPC bridge:
    ```json
    {
      "tag": "h1",
      "text": "Welcome",
      "id": "hero-title",
      "classes": "hero-title main",
      "selector": "#hero-title",
      "src": null,
      "file": "index.html"
    }
    ```
- Receives `{ mode: 'select' | 'interact' }` messages from parent to toggle modes
- Receives `{ selector, property, newValue }` for live DOM preview updates (no file save yet)

---

### [NEW] Renderer — `renderer/renderer.js`

**State machine:**
```
projectPath        ← absolute path to the website folder
activeFile         ← currently previewed HTML file
selectedElement    ← { tag, selector, file, ... }
pendingChanges[]   ← array of {file, selector, property, newValue}
history[]          ← undo stack (per session)
```

**UI Sections:**

1. **Toolbar** (top)
   - Project name / open folder button
   - File switcher dropdown (lists all `.html` files in project)
   - `[🖱 Select Elements]` / `[🌐 Interact with Website]` toggle

2. **Edit Panel** (left sidebar)
   - Shows `No element selected` placeholder by default
   - When element is selected, renders appropriate sub-panel:
     - **Text panel** (h1–h6, p, span, button, a, li, label): editable `<textarea>`, read-only tag/class/ID info
     - **Image panel** (img): current src path, `[Choose Image]` button, live preview thumbnail
     - **Input panel** (input, textarea): editable placeholder / value
     - **Link panel** (a): editable href + text

3. **Bottom Bar**
   - `[↩ Undo]` button (grayed when empty)
   - `[Update Website (N changes)]` button — only active when `pendingChanges.length > 0`; pulses orange when dirty
   - `[✓ All saved]` confirmation flash after save

**Live Preview flow:**
- On text change in panel → `postMessage` to webview → `inject.js` sets `element.innerText`
- On image pick → main copies file → returns new path → `postMessage` to webview → `inject.js` sets `img.src`
- Both push to `pendingChanges[]` and `history[]`

**Undo:**
- Each change entry has `{selector, property, oldValue, newValue}`
- Undo pops top of history, applies `oldValue` to DOM and removes/updates `pendingChanges`

**Save:**
- Sends `pendingChanges` array to main via IPC `save-changes`
- Main iterates, opens each file with Cheerio, patches, writes
- On success → `pendingChanges = []`, button resets

---

### [NEW] UI Styles — `renderer/styles.css`

Premium dark editor aesthetic:
- Color palette: deep slate background (`#0f1117`), accent indigo/violet, warm amber for dirty state
- Glassmorphism panels with subtle border glow
- Google Font: **Inter**
- Smooth transitions on mode toggle, element selection highlight fade-in
- Hover highlight injected into webview: `2px solid #6366f1` ring + floating `<div>` label badge
- Button states: normal → hover → active → disabled with micro-animations

---

## Change Object Schema

Every edit is stored as:
```json
{
  "file": "index.html",
  "selector": "#hero-title",
  "property": "textContent",
  "oldValue": "Welcome",
  "newValue": "Welcome to VG Racing"
}
```

Properties supported: `textContent`, `src`, `href`, `placeholder`, `value`, `alt`

---

## Editable vs Ignored Elements

| ✅ Editable | ❌ Ignored |
|---|---|
| h1–h6, p, span, button, a | div, section, main, article |
| img | nav, header, footer |
| li, label | svg, script, style |
| input (placeholder/value) | canvas |
| textarea | Any element with no direct text/media |

---

## User Review Required

> [!IMPORTANT]
> **Image asset destination** — The plan copies all chosen images into `{projectRoot}/assets/`. If the project uses a different assets folder (e.g., `images/`, `img/`, `static/`), the app will ask the user to confirm or select the correct folder on first image upload.

> [!IMPORTANT]
> **Selector stability** — Elements without `id` or unique `class` will use a positional selector (e.g., `section:nth-child(2) > p:first-child`). This is reliable for single-session edits but may break if the HTML structure changes between sessions. A future enhancement could add `data-cms-id` attributes.

> [!NOTE]
> **Multi-file support** — The file dropdown will list all `.html` files found in the project root (non-recursive for now). Sub-directory pages can be added later.

---

## Open Questions

> [!IMPORTANT]
> **Undo scope**: Should undo work across saves (i.e., revert already-saved changes by re-writing the file), or only within the current unsaved session? The plan currently does **session-only** undo (no post-save revert).

> [!NOTE]
> **SEO meta editing**: The architecture supports it (meta tags have selectors like `meta[name="description"]`). Should this be included in v1 or deferred?

---

## Verification Plan

### Automated
- `npm start` — Electron window opens, no errors in DevTools console

### Manual Walkthrough
1. Open a static HTML project folder
2. Toggle **Select Elements** mode → hover elements → confirm highlight ring appears
3. Click an `<h1>` → confirm left panel shows tag/class/id and editable text area
4. Edit text → confirm live preview updates instantly with no file save
5. Click an `<img>` → Choose Image → confirm thumbnail updates in preview
6. Click **Update Website** → open the HTML file in a text editor and confirm the source was patched correctly
7. Toggle back to **Interact** mode → confirm links, buttons, menus all work normally
8. Test **Undo** — confirm previous values are restored in preview
9. Verify unsaved changes counter increments/decrements correctly
