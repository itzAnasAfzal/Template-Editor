/**
 * preload.js — Secure IPC bridge
 * Exposes only safe, named methods to the renderer via contextBridge.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('editorAPI', {
  // Window controls
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close:    () => ipcRenderer.send('window-close'),

  // Project
  openProject:     ()        => ipcRenderer.invoke('open-project'),
  readFile:        (path)    => ipcRenderer.invoke('read-file', path),

  // Save
  saveChanges:     (changes) => ipcRenderer.invoke('save-changes', changes),

  // Assets
  openImageDialog: ()                         => ipcRenderer.invoke('open-image-dialog'),
  copyAsset:       (sourcePath, projectPath)  => ipcRenderer.invoke('copy-asset', { sourcePath, projectPath }),

  // Inject script
  getWebviewPreload: () => ipcRenderer.invoke('get-webview-preload'),
  readInjectScript: () => ipcRenderer.invoke('read-inject-script'),
});
