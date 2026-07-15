const { contextBridge, ipcRenderer } = require("electron");

window.__cmsPreloadLoaded = true;
console.log("[cms-preload] preload loaded");

contextBridge.exposeInMainWorld("cmsBridge", {
  sendToHost(message) {
    ipcRenderer.sendToHost("cms-message", message);
  },
  ping() {
    return true;
  },
});

ipcRenderer.on("cms-to-page", (_event, message) => {
  window.postMessage(message, "*");
});
