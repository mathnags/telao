const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  listSources: () => ipcRenderer.invoke('list-sources'),
  chooseSource: (id, audio) => ipcRenderer.invoke('choose-source', id, audio),
  iceServers: () => ipcRenderer.invoke('ice-servers'),
  onUpdateReady: (callback) => ipcRenderer.on('update-ready', (_e, version) => callback(String(version))),
  installUpdate: () => ipcRenderer.invoke('install-update'),
});
