/**
 * renderer.js — Editor State Machine
 * ─────────────────────────────────────────────────────────────────────────────
 * Manages: project state, webview, mode toggle, edit panels,
 *          live preview, change tracking, undo stack, and save.
 * ─────────────────────────────────────────────────────────────────────────────
 */

"use strict";

// ── State ────────────────────────────────────────────────────────────────────

const state = {
  projectPath: null, // Absolute path to project folder
  activeFile: null, // Absolute path to currently-loaded HTML
  activeFileName: null, // Basename of activeFile
  mode: "interact", // 'interact' | 'select'
  selected: null, // Currently-selected element info
  pendingChanges: [], // [{file, selector, property, oldValue, newValue}]
  history: [], // Undo stack (same shape as pendingChanges entries)
  injectReady: false, // Whether inject.js is active in the webview
};

// ── DOM Refs ──────────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

const webview = $("preview-webview");
const previewEmpty = $("preview-empty");
const modeIndicator = $("mode-indicator");
const modeIndicatorTx = $("mode-indicator-text");

const btnOpenProject = $("btn-open-project");
const fileSwitcher = $("file-switcher");
const fileSwitcherWrap = $("file-switcher-wrap");
const projectNameDisp = $("project-name-display");

const btnInteract = $("btn-interact");
const btnSelect = $("btn-select");

const editArea = $("edit-area");
const placeholderSt = $("placeholder-state");
const noProjectSt = $("no-project-state");
const textPanel = $("text-panel");
const imagePanel = $("image-panel");
const linkPanel = $("link-panel");
const inputPanel = $("input-panel");

const btnUndo = $("btn-undo");
const btnSave = $("btn-save");
const btnSaveLabel = $("btn-save-label");

const toast = $("toast");

// ── Toast ────────────────────────────────────────────────────────────────────

let toastTimer;
let selectionPollTimer = null;

function showToast(msg, type = "", duration = 2500) {
  clearTimeout(toastTimer);
  toast.textContent = msg;
  toast.className = `show ${type}`.trim();
  toastTimer = setTimeout(() => {
    toast.className = "hidden";
  }, duration);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function showPanel(panel) {
  [
    placeholderSt,
    noProjectSt,
    textPanel,
    imagePanel,
    linkPanel,
    inputPanel,
  ].forEach((p) => p.classList.add("hidden"));
  if (panel) panel.classList.remove("hidden");
}

function updateSaveButton() {
  const n = state.pendingChanges.length;
  if (n === 0) {
    btnSave.classList.add("hidden");
    btnSaveLabel.textContent = "Update Website";
  } else {
    btnSave.classList.remove("hidden");
    btnSaveLabel.textContent =
      n === 1 ? "Update Website (1 change)" : `Update Website (${n} changes)`;
  }
  btnUndo.disabled = state.history.length === 0;
}

function sendToWebview(msg) {
  if (!webview || webview.classList.contains("hidden")) return;

  try {
    webview.send("cms-to-page", msg);
  } catch (error) {
    console.warn("Failed to send message to webview via ipc:", error);
  }

  try {
    webview.contentWindow.postMessage(msg, "*");
  } catch (error) {
    console.warn("Failed to send message to webview via postMessage:", error);
  }
}

function startSelectionPolling() {
  if (selectionPollTimer) {
    clearInterval(selectionPollTimer);
    selectionPollTimer = null;
  }

  if (state.mode !== "select") return;

  selectionPollTimer = setInterval(async () => {
    if (!webview || webview.classList.contains("hidden")) return;

    try {
      const info = await webview.executeJavaScript(
        `
        (() => {
          const el = document.querySelector('[data-cms-selected]');
          if (!el) return null;
          el.removeAttribute('data-cms-selected');

          const tag = el.tagName.toLowerCase();
          const id = el.id ? '#' + CSS.escape(el.id) : null;
          const classes = typeof el.className === 'string' ? el.className.trim() : '';

          const parts = [];
          let current = el;
          while (current && current !== document.body) {
            let part = current.tagName.toLowerCase();
            if (current.id) {
              parts.unshift('#' + CSS.escape(current.id));
              break;
            }
            const siblings = Array.from(current.parentElement?.children || []).filter(
              (s) => s.tagName === current.tagName,
            );
            if (siblings.length > 1) {
              const idx = siblings.indexOf(current) + 1;
              part += ':nth-of-type(' + idx + ')';
            }
            parts.unshift(part);
            current = current.parentElement;
          }

          return {
            tag,
            selector: parts.join(' > '),
            id: el.id || null,
            classes,
            text: (tag !== 'img' && tag !== 'input' && tag !== 'textarea') ? el.textContent.trim() : null,
            src: tag === 'img' ? el.getAttribute('src') : null,
            href: tag === 'a' ? el.getAttribute('href') : null,
            placeholder: (tag === 'input' || tag === 'textarea') ? el.getAttribute('placeholder') : null,
            value: (tag === 'input' || tag === 'textarea') ? el.value : null,
            alt: tag === 'img' ? (el.getAttribute('alt') || '') : null,
          };
        })();
      `,
        true,
      );

      if (info) {
        onElementSelected(info);
      }
    } catch (error) {
      console.warn("Selection poll failed:", error);
    }
  }, 120);
}

// ── Open Project ──────────────────────────────────────────────────────────────

btnOpenProject.addEventListener("click", async () => {
  const result = await window.editorAPI.openProject();
  if (!result) return;

  const { projectPath, htmlFiles } = result;
  state.projectPath = projectPath;

  // Populate file switcher
  fileSwitcher.innerHTML = "";
  if (!htmlFiles.length) {
    showToast("No HTML files found in that folder.", "error");
    return;
  }

  htmlFiles.forEach((f) => {
    const opt = document.createElement("option");
    opt.value = f.path;
    opt.textContent = f.name;
    fileSwitcher.appendChild(opt);
  });

  fileSwitcherWrap.classList.remove("hidden");

  // Show project name in titlebar
  const parts = projectPath.replace(/\\/g, "/").split("/");
  const folderName = parts[parts.length - 1];
  projectNameDisp.textContent = folderName;

  // Load first file
  loadFile(htmlFiles[0].path);
  showToast(`Opened: ${folderName}`, "success");
});

fileSwitcher.addEventListener("change", () => {
  if (fileSwitcher.value) loadFile(fileSwitcher.value);
});

async function loadFile(filePath) {
  state.activeFile = filePath;
  state.activeFileName = filePath.replace(/\\/g, "/").split("/").pop();
  state.injectReady = false;
  state.selected = null;
  showPanel(placeholderSt);
  startSelectionPolling();

  // Show webview
  previewEmpty.classList.add("hidden");
  webview.classList.remove("hidden");

  try {
    const preloadPath = await window.editorAPI.getWebviewPreload();
    if (preloadPath) {
      webview.setAttribute("preload", preloadPath);
    }
  } catch (error) {
    console.warn("Unable to attach webview preload bridge:", error);
  }

  // Electron's webview needs a file:// URL
  const fileUrl = "file:///" + filePath.replace(/\\/g, "/");
  webview.src = fileUrl;
}

async function injectSelectionScript() {
  if (!webview || webview.classList.contains("hidden")) return;

  try {
    const script = await window.editorAPI.readInjectScript();
    await webview.executeJavaScript(script, true);
    state.injectReady = true;
    sendToWebview({ type: "cms-set-mode", payload: state.mode });
  } catch (e) {
    console.error("Inject failed:", e);
  }
}

// ── Webview events ────────────────────────────────────────────────────────────

webview.addEventListener("console-message", (event) => {
  console.log(`[webview:${event.level}] ${event.message}`);
});

webview.addEventListener("did-finish-load", async () => {
  setTimeout(async () => {
    try {
      const bridgeReady = await webview.executeJavaScript(
        "window.cmsBridge && typeof window.cmsBridge.ping === 'function' ? window.cmsBridge.ping() : false",
        true,
      );
      console.log("[renderer] bridge ready", bridgeReady);
      if (bridgeReady) {
        showToast("Selection bridge ready", "success", 1000);
      }
    } catch (error) {
      console.warn("Guest readiness check failed", error);
    }

    injectSelectionScript();
    startSelectionPolling();
  }, 300);
});

// Receive messages from inject.js inside the webview (via preload relay)
webview.addEventListener("ipc-message", (event) => {
  const { channel, args = [] } = event;
  if (channel !== "cms-message") return;

  const [message] = args;
  console.log("[renderer] ipc-message", message);
  const { type, payload } = message || {};
  if (type === "cms-inject-ready") {
    state.injectReady = true;
    sendToWebview({ type: "cms-set-mode", payload: state.mode });
    return;
  }
  if (type === "cms-element-selected") {
    onElementSelected(payload);
  }
});

window.addEventListener("message", (e) => {
  const { type, payload } = e.data || {};
  if (type === "cms-inject-ready") {
    state.injectReady = true;
    sendToWebview({ type: "cms-set-mode", payload: state.mode });
    return;
  }
  if (type === "cms-element-selected") {
    onElementSelected(payload);
  }
});

// ── Mode Toggle ───────────────────────────────────────────────────────────────

btnInteract.addEventListener("click", () => setMode("interact"));
btnSelect.addEventListener("click", () => setMode("select"));

function setMode(newMode) {
  state.mode = newMode;
  btnInteract.classList.toggle("active", newMode === "interact");
  btnSelect.classList.toggle("active", newMode === "select");

  if (newMode === "select") {
    modeIndicator.classList.remove("hidden");
    modeIndicatorTx.textContent = "🖱 Select Mode — Click an element to edit";
  } else {
    modeIndicator.classList.add("hidden");
    // Deselect
    state.selected = null;
    showPanel(placeholderSt);
  }

  sendToWebview({ type: "cms-set-mode", payload: newMode });
  startSelectionPolling();
}

// ── Element Selected ──────────────────────────────────────────────────────────

function onElementSelected(info) {
  state.selected = { ...info, file: state.activeFile };

  const { tag, selector, id, classes } = info;

  if (tag === "img") {
    populateImagePanel(info);
    showPanel(imagePanel);
    return;
  }

  if (tag === "a") {
    populateLinkPanel(info);
    showPanel(linkPanel);
    return;
  }

  if (tag === "input" || tag === "textarea") {
    populateInputPanel(info);
    showPanel(inputPanel);
    return;
  }

  // Default: text panel
  populateTextPanel(info);
  showPanel(textPanel);
}

// ── Text Panel ────────────────────────────────────────────────────────────────

function populateTextPanel(info) {
  const { tag, text, selector, id, classes } = info;
  $("text-tag-badge").textContent = tag.toUpperCase();
  $("text-selector-display").textContent = selector;
  $("text-input").value = text || "";
  $("meta-tag").textContent = tag;
  $("meta-id").textContent = id || "";
  $("meta-classes").textContent = classes || "";
}

$("text-input").addEventListener("input", (e) => {
  if (!state.selected) return;
  const newValue = e.target.value;
  liveUpdate(state.selected.selector, "textContent", newValue);
});

$("text-input").addEventListener("change", (e) => {
  if (!state.selected) return;
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "textContent",
    oldValue: state.selected.text || "",
    newValue: e.target.value,
  });
  state.selected.text = e.target.value; // Update so subsequent undo knows old
});

// ── Image Panel ───────────────────────────────────────────────────────────────

function populateImagePanel(info) {
  const { selector, id, classes, src, alt } = info;
  $("img-selector-display").textContent = selector;
  $("img-src-display").textContent = src || "";
  $("img-meta-id").textContent = id || "";
  $("img-meta-classes").textContent = classes || "";
  $("alt-input").value = alt || "";

  // Resolve preview: prefix with project path for local images
  const previewSrc = resolvePreviewSrc(src);
  $("img-preview").src = previewSrc || "";
  $("img-preview").style.display = previewSrc ? "block" : "none";
}

function resolvePreviewSrc(src) {
  if (!src) return "";
  if (src.startsWith("http") || src.startsWith("data:")) return src;
  if (state.projectPath) {
    return (
      "file:///" +
      (state.projectPath + "/" + src).replace(/\\/g, "/").replace(/\/\//g, "/")
    );
  }
  return src;
}

$("btn-choose-image").addEventListener("click", async () => {
  if (!state.selected || !state.projectPath) return;

  const sourcePath = await window.editorAPI.openImageDialog();
  if (!sourcePath) return;

  showToast("Copying image…");

  const result = await window.editorAPI.copyAsset(
    sourcePath,
    state.projectPath,
  );
  if (!result) {
    showToast("Failed to copy image.", "error");
    return;
  }

  const { relativePath } = result;
  const oldSrc = state.selected.src || "";

  // Update panel display
  $("img-src-display").textContent = relativePath;
  const previewSrc = resolvePreviewSrc(relativePath);
  $("img-preview").src = previewSrc;
  $("img-preview").style.display = "block";

  // Live webview update
  liveUpdate(state.selected.selector, "src", relativePath);

  // Record change
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "src",
    oldValue: oldSrc,
    newValue: relativePath,
  });

  state.selected.src = relativePath;
  showToast(`Image added: ${result.fileName}`, "success");
});

$("alt-input").addEventListener("change", (e) => {
  if (!state.selected) return;
  const newValue = e.target.value;
  const oldValue = state.selected.alt || "";
  liveUpdate(state.selected.selector, "alt", newValue);
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "alt",
    oldValue,
    newValue,
  });
  state.selected.alt = newValue;
});

// ── Link Panel ────────────────────────────────────────────────────────────────

function populateLinkPanel(info) {
  const { selector, text, href, id, classes } = info;
  $("link-selector-display").textContent = selector;
  $("link-text-input").value = text || "";
  $("link-href-input").value = href || "";
  $("link-meta-id").textContent = id || "";
  $("link-meta-classes").textContent = classes || "";
}

$("link-text-input").addEventListener("input", (e) => {
  if (!state.selected) return;
  liveUpdate(state.selected.selector, "textContent", e.target.value);
});

$("link-text-input").addEventListener("change", (e) => {
  if (!state.selected) return;
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "textContent",
    oldValue: state.selected.text || "",
    newValue: e.target.value,
  });
  state.selected.text = e.target.value;
});

$("link-href-input").addEventListener("change", (e) => {
  if (!state.selected) return;
  const newVal = e.target.value;
  liveUpdate(state.selected.selector, "href", newVal);
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "href",
    oldValue: state.selected.href || "",
    newValue: newVal,
  });
  state.selected.href = newVal;
});

// ── Input Panel ───────────────────────────────────────────────────────────────

function populateInputPanel(info) {
  const { tag, selector, placeholder, value } = info;
  $("input-tag-badge").textContent = tag.toUpperCase();
  $("input-selector-display").textContent = selector;
  $("input-placeholder-field").value = placeholder || "";
  $("input-value-field").value = value || "";
}

$("input-placeholder-field").addEventListener("change", (e) => {
  if (!state.selected) return;
  const newVal = e.target.value;
  liveUpdate(state.selected.selector, "placeholder", newVal);
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "placeholder",
    oldValue: state.selected.placeholder || "",
    newValue: newVal,
  });
  state.selected.placeholder = newVal;
});

$("input-value-field").addEventListener("change", (e) => {
  if (!state.selected) return;
  const newVal = e.target.value;
  liveUpdate(state.selected.selector, "value", newVal);
  recordChange({
    file: state.selected.file,
    selector: state.selected.selector,
    property: "value",
    oldValue: state.selected.value || "",
    newValue: newVal,
  });
  state.selected.value = newVal;
});

// ── Live Preview Update ────────────────────────────────────────────────────────

function liveUpdate(selector, property, newValue) {
  sendToWebview({
    type: "cms-update-element",
    payload: { selector, property, newValue },
  });
}

// ── Change Recording ──────────────────────────────────────────────────────────

function recordChange(change) {
  /**
   * Merge with existing pending change for the same {file + selector + property}
   * so we only keep the latest newValue (but preserve the original oldValue).
   */
  const existing = state.pendingChanges.find(
    (c) =>
      c.file === change.file &&
      c.selector === change.selector &&
      c.property === change.property,
  );

  if (existing) {
    existing.newValue = change.newValue;
  } else {
    state.pendingChanges.push({ ...change });
  }

  // Push to undo history (always the full delta)
  state.history.push({ ...change });
  updateSaveButton();
}

// ── Undo ──────────────────────────────────────────────────────────────────────

btnUndo.addEventListener("click", () => {
  if (!state.history.length) return;

  const last = state.history.pop();

  // Revert live DOM
  liveUpdate(last.selector, last.property, last.oldValue);

  // Update or remove from pendingChanges
  const idx = state.pendingChanges.findIndex(
    (c) =>
      c.file === last.file &&
      c.selector === last.selector &&
      c.property === last.property,
  );

  if (idx !== -1) {
    if (state.pendingChanges[idx].oldValue === last.oldValue) {
      // Back to original — remove the pending change entirely
      state.pendingChanges.splice(idx, 1);
    } else {
      state.pendingChanges[idx].newValue = last.oldValue;
    }
  }

  // Update the visible edit panel input if the undone element is still selected
  if (state.selected && state.selected.selector === last.selector) {
    syncPanelToUndo(last);
  }

  updateSaveButton();
  showToast("Undone ↩");
});

function syncPanelToUndo(change) {
  switch (change.property) {
    case "textContent":
      if (!$("text-input").classList.contains("hidden"))
        $("text-input").value = change.oldValue;
      if (!$("link-text-input").classList.contains("hidden"))
        $("link-text-input").value = change.oldValue;
      break;
    case "src":
      $("img-src-display").textContent = change.oldValue;
      $("img-preview").src = resolvePreviewSrc(change.oldValue);
      break;
    case "href":
      $("link-href-input").value = change.oldValue;
      break;
    case "placeholder":
      $("input-placeholder-field").value = change.oldValue;
      break;
    case "alt":
      $("alt-input").value = change.oldValue;
      break;
  }
}

// ── Save ──────────────────────────────────────────────────────────────────────

btnSave.addEventListener("click", async () => {
  if (!state.pendingChanges.length) return;

  btnSave.disabled = true;
  btnSaveLabel.textContent = "Saving…";

  const result = await window.editorAPI.saveChanges(state.pendingChanges);

  btnSave.disabled = false;

  if (result.success) {
    const count = state.pendingChanges.length;
    state.pendingChanges = [];
    state.history = [];
    updateSaveButton();
    showToast(
      `✓ ${count} change${count > 1 ? "s" : ""} saved to HTML files`,
      "success",
      3000,
    );
  } else {
    showToast(`Save errors: ${result.errors.join(", ")}`, "error", 5000);
    btnSave.disabled = false;
    updateSaveButton();
    console.error("Save errors:", result.errors);
  }
});

// ── Titlebar Controls ─────────────────────────────────────────────────────────

$("btn-minimize").addEventListener("click", () => window.editorAPI.minimize());
$("btn-maximize").addEventListener("click", () => window.editorAPI.maximize());
$("btn-close").addEventListener("click", () => window.editorAPI.close());

// ── Init ──────────────────────────────────────────────────────────────────────

(function init() {
  showPanel(noProjectSt);
  updateSaveButton();
})();
