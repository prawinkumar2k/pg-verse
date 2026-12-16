const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pgverseDesktop', {
  show: () => ipcRenderer.send('pgverse:show'),
  retry: () => ipcRenderer.send('pgverse:retry'),
});
