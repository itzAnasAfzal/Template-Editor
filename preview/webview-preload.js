const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cmsBridge", {
  sendToHost(message) {
    ipcRenderer.sendToHost("cms-message", message);
  },
});
