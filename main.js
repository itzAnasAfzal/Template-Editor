/**
 * main.js — Electron Main Process
 * Handles: window creation, IPC routing, file I/O, HTML parsing (Cheerio), asset management
 */

const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  session,
} = require("electron");
const path = require("path");
const fs = require("fs");
const cheerio = require("cheerio");
const { pathToFileURL } = require("url");

// ─── Window ─────────────────────────────────────────────────────────────────

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    frame: false, // Custom titlebar
    backgroundColor: "#0f1117",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true, // Enable <webview>
    },
    icon: path.join(__dirname, "renderer", "icon.png"),
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  // // Open Chrome DevTools
  // mainWindow.webContents.openDevTools({
  //   mode: "detach",
  // });
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  // Allow webview to load local file:// pages
  mainWindow.webContents.session.setPermissionRequestHandler(
    (wc, permission, cb) => {
      cb(true);
    },
  );
}

app.whenReady().then(() => {
  // Allow local file loading inside webview
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src * 'unsafe-inline' 'unsafe-eval' data: blob: file:",
        ],
      },
    });
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// ─── IPC: Window controls ────────────────────────────────────────────────────

ipcMain.on("window-minimize", () => mainWindow.minimize());
ipcMain.on("window-maximize", () => {
  mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
});
ipcMain.on("window-close", () => mainWindow.close());

function getProjectRoot() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (app.isPackaged) {
    return path.dirname(app.getPath("exe"));
  }
  return __dirname;
}

ipcMain.handle("open-project", async () => {
  // const result = await dialog.showOpenDialog(mainWindow, {
  //   title: "Open Website Folder",
  //   properties: ["openDirectory"],
  // });
  //
  // if (result.canceled || !result.filePaths.length) return null;
  //
  // const projectPath = result.filePaths[0];

  const baseDir = getProjectRoot();
  const projectPath = path.join(baseDir, "main");
  console.log("[main] Target projectPath:", projectPath);
  if (!fs.existsSync(projectPath)) {
    fs.mkdirSync(projectPath, { recursive: true });
  }
  const htmlFiles = scanHtmlFiles(projectPath);

  return { projectPath, htmlFiles };
});

function scanHtmlFiles(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".html"))
      .map((f) => ({ name: f, path: path.join(dir, f) }));
  } catch {
    return [];
  }
}

function findElementByPath($, rootEl, path = []) {
  let current = rootEl;
  for (const index of path) {
    if (!current || !current.length) return null;
    const children = current.children().toArray();
    const target = children[index];
    if (!target) return null;
    current = $(target);
  }
  return current && current.length ? current.get(0) : null;
}

function findTextNodeAtPath($, rootEl, path = []) {
  let current = rootEl;
  for (const index of path) {
    if (!current || !current.length) return null;
    const nodes = current.contents().toArray();
    const target = nodes[index];
    if (!target) return null;
    current = $(target);
  }
  return current && current.length ? current.get(0) : null;
}

// ─── IPC: Read HTML File ─────────────────────────────────────────────────────

ipcMain.handle("read-file", async (_, filePath) => {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    return null;
  }
});

// ─── IPC: Save Changes (Cheerio surgical patch) ──────────────────────────────

ipcMain.handle("save-changes", async (_, changes) => {
  /**
   * changes: Array of {
   *   file: absolute path,
   *   selector: CSS selector string,
   *   property: 'textContent' | 'src' | 'href' | 'placeholder' | 'value' | 'alt',
   *   newValue: string
   * }
   */

  // Group by file
  const byFile = {};
  for (const change of changes) {
    if (!byFile[change.file]) byFile[change.file] = [];
    byFile[change.file].push(change);
  }

  const errors = [];

  for (const [filePath, fileChanges] of Object.entries(byFile)) {
    try {
      let html = fs.readFileSync(filePath, "utf8");
      const $ = cheerio.load(html, { decodeEntities: false });

      for (const change of fileChanges) {
        let el = $(change.selector);

        if (!el.length) {
          // Fallback: remove strict child combinators and nth-of-type on common wrapper tags
          let loose = change.selector.replace(/\s*>\s*/g, " ");
          loose = loose.replace(
            /(div|span|section):nth-of-type\(\d+\)\s*/g,
            "",
          );
          loose = loose.trim();

          if (loose) {
            el = $(loose);
          }

          // Last resort fallback if it has an ID
          if (!el.length && change.selector.includes("#")) {
            const idMatch = change.selector.match(/(#[^\s>:]+)/);
            if (idMatch) {
              const idPart = idMatch[1];
              const tagPart = change.selector
                .split(">")
                .pop()
                .split(":")[0]
                .trim();
              el = $(`${idPart} ${tagPart}`);
            }
          }
        }

        if (!el.length) {
          errors.push(
            `Selector not found: ${change.selector} in ${path.basename(filePath)}`,
          );
          continue;
        }

        switch (change.property) {
          case "textContent":
            el.text(change.newValue);
            break;
          case "textNode": {
            const targetEl = el;
            const textNode = targetEl
              ? findTextNodeAtPath($, targetEl, change.path || [])
              : null;
            if (textNode) {
              textNode.data = change.newValue;
            } else {
              errors.push(
                `Text node not found for ${path.basename(filePath)} using selector ${change.selector}`,
              );
            }
            break;
          }
          case "html":
            el.html(change.newValue);
            break;
          case "src":
            el.attr("src", change.newValue);
            break;
          case "href":
            el.attr("href", change.newValue);
            break;
          case "placeholder":
            el.attr("placeholder", change.newValue);
            break;
          case "value":
            el.attr("value", change.newValue);
            break;
          case "alt":
            el.attr("alt", change.newValue);
            break;
          default:
            el.attr(change.property, change.newValue);
        }
      }

      fs.writeFileSync(filePath, $.html(), "utf8");
    } catch (err) {
      errors.push(`Failed to save ${path.basename(filePath)}: ${err.message}`);
    }
  }

  return { success: errors.length === 0, errors };
});

// ─── IPC: Copy Asset ─────────────────────────────────────────────────────────

ipcMain.handle("open-image-dialog", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose Image",
    filters: [
      {
        name: "Images",
        extensions: ["jpg", "jpeg", "png", "gif", "webp", "svg", "avif"],
      },
    ],
    properties: ["openFile"],
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle("copy-asset", async (_, { sourcePath, projectPath }) => {
  /**
   * Copies the chosen image into projectPath/assets/
   * Returns the relative src path (e.g. "assets/car.png")
   */
  const assetsDir = findAssetsDir(projectPath);
  const fileName = path.basename(sourcePath);
  const destPath = path.join(assetsDir, fileName);

  // Avoid overwrite: rename if exists
  let finalDest = destPath;
  let finalName = fileName;
  if (fs.existsSync(destPath)) {
    const ext = path.extname(fileName);
    const base = path.basename(fileName, ext);
    const stamp = Date.now();
    finalName = `${base}_${stamp}${ext}`;
    finalDest = path.join(assetsDir, finalName);
  }

  fs.copyFileSync(sourcePath, finalDest);

  // Return relative path from project root
  const relative = path.relative(projectPath, finalDest).replace(/\\/g, "/");
  return {
    relativePath: relative,
    absolutePath: finalDest,
    fileName: finalName,
  };
});

/**
 * Find or create an assets directory in the project.
 * Checks: assets/, images/, img/, static/ — picks first existing, else creates assets/
 */
function findAssetsDir(projectPath) {
  const candidates = ["assets", "images", "img", "static"];
  for (const c of candidates) {
    const p = path.join(projectPath, c);
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return p;
  }
  const fallback = path.join(projectPath, "assets");
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

// ─── IPC: Get inject script path ─────────────────────────────────────────────

ipcMain.handle("get-webview-preload", async () => {
  return pathToFileURL(
    path.join(__dirname, "preview", "webview-preload.js"),
  ).toString();
});

ipcMain.handle("get-inject-script", async () => {
  return path.join(__dirname, "preview", "inject.js");
});

ipcMain.handle("read-inject-script", async () => {
  return fs.readFileSync(path.join(__dirname, "preview", "inject.js"), "utf8");
});
